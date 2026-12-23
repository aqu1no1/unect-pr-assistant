import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { UnrecoverableError } from 'bullmq';
import type { Repository } from 'typeorm';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import { hasGlobalView } from '@/auth/global-roles.js';
import { notificationDeliveryFailures } from '@/metrics/counters.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import type { JobContext } from '@/queues/job-context.js';
import { RescheduleJobError } from '@/queues/run-job.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { isBusinessTime, nextBusinessTime } from './business-calendar.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationKind } from './enums/notification-kind.enum.js';
import { NotificationStatus } from './enums/notification-status.enum.js';
import { buildNotificationText } from './notification-message.js';
import { NotificationPlanner } from './notification-planner.service.js';
import {
	DeliveryResult,
	NOTIFICATION_PROVIDER,
	PermanentDeliveryError,
	TemporaryDeliveryError,
	type NotificationPayload,
	type NotificationProvider,
} from './notification-provider.port.js';
import type { NotificationSettings } from './notification-schedule.js';
import { DeliveryOutcomeUnknownError, type NotificationSender } from './notification-sender.port.js';
import { NOTIFICATION_SETTINGS } from './notification-settings.js';

const DELIVERED_STATUS: Record<DeliveryResult, NotificationStatus> = {
	[DeliveryResult.DELIVERED]: NotificationStatus.SENT,
	[DeliveryResult.ACCEPTED]: NotificationStatus.ACCEPTED,
};

const UNKNOWN_OUTCOME_CODE = 'OUTCOME_UNKNOWN';

function failureCode(error: unknown): string {
	if (error instanceof DeliveryOutcomeUnknownError) {
		return UNKNOWN_OUTCOME_CODE;
	}
	if (error instanceof PermanentDeliveryError || error instanceof TemporaryDeliveryError) {
		return error.code;
	}
	return 'UNEXPECTED';
}

@Injectable()
export class NotificationDeliveryService implements NotificationSender {
	private readonly logger = new Logger(NotificationDeliveryService.name);

	constructor(
		@InjectRepository(Notification) private readonly notifications: Repository<Notification>,
		@Inject(NOTIFICATION_PROVIDER) private readonly provider: NotificationProvider,
		@Inject(NOTIFICATION_SETTINGS) private readonly settings: NotificationSettings,
		private readonly access: AccessPolicy,
		private readonly planner: NotificationPlanner,
	) {}

	async plan(): Promise<void> {
		await this.planner.planReminders();
	}

	async send(notificationId: string, { correlationId, isLastAttempt }: JobContext): Promise<void> {
		const notification = await this.load(notificationId);
		if (notification === null || notification.status !== NotificationStatus.PENDING) {
			return;
		}
		const now = new Date();
		if (!isBusinessTime(now, this.settings.calendar)) {
			const delayMs = nextBusinessTime(now, this.settings.calendar).getTime() - now.getTime();
			throw new RescheduleJobError(delayMs, 'Fora do horário comercial');
		}
		if (!(await this.stillDeliverable(notification))) {
			await this.finish(notification, NotificationStatus.CANCELLED, null);
			this.logger.log({ correlationId, notificationId, kind: notification.kind }, 'Aviso cancelado');
			return;
		}
		await this.deliver(notification, this.payload(notification, now), { correlationId, isLastAttempt });
	}

	private async deliver(
		notification: Notification,
		payload: NotificationPayload,
		{ correlationId, isLastAttempt }: JobContext,
	): Promise<void> {
		const notificationId = notification.id;
		try {
			const result = await this.provider.send(payload);
			await this.finish(notification, DELIVERED_STATUS[result], null);
			this.logger.log({ correlationId, notificationId, kind: notification.kind, result }, 'Aviso enviado');
		} catch (error) {
			notificationDeliveryFailures.inc({ code: failureCode(error) });
			if (error instanceof DeliveryOutcomeUnknownError) {
				await this.recordAttempt(notification, UNKNOWN_OUTCOME_CODE);
				throw error;
			}
			if (error instanceof PermanentDeliveryError) {
				await this.finish(notification, NotificationStatus.FAILED, error.code);
				throw new UnrecoverableError(error.message);
			}
			if (error instanceof TemporaryDeliveryError) {
				await this.temporaryFailure(notification, error, isLastAttempt);
			}
			throw error;
		}
	}

	private async temporaryFailure(
		notification: Notification,
		error: TemporaryDeliveryError,
		isLastAttempt: boolean,
	): Promise<void> {
		if (isLastAttempt) {
			await this.finish(notification, NotificationStatus.FAILED, error.code);
			throw new UnrecoverableError(error.message);
		}
		await this.recordAttempt(notification, error.code);
		if (error.retryAfterMs !== null) {
			throw new RescheduleJobError(error.retryAfterMs, error.message);
		}
	}

	private load(id: string): Promise<Notification | null> {
		return this.notifications.findOne({
			where: { id },
			relations: { recipientUser: true, pendingAction: { pullRequest: { repository: { project: true } } } },
		});
	}

	private async stillDeliverable(notification: Notification): Promise<boolean> {
		const { recipientUser: recipient, pendingAction: action } = notification;
		if (
			action.status !== PendingActionStatus.OPEN ||
			action.pullRequest.state !== PullRequestState.OPEN ||
			recipient.status !== UserStatus.ACTIVE ||
			recipient.telegramUserId === null
		) {
			return false;
		}
		const allowedRecipient =
			notification.kind === NotificationKind.ESCALATION
				? hasGlobalView(recipient.role)
				: action.responsibleUserId === recipient.id;
		return allowedRecipient && this.access.canDeliverNotification(notification.id);
	}

	private payload(notification: Notification, now: Date): NotificationPayload {
		const { pendingAction: action } = notification;
		const { pullRequest } = action;
		const { project } = pullRequest.repository;
		return {
			notificationId: notification.id,
			kind: notification.kind,
			chatId: notification.recipientUser.telegramUserId ?? '',
			parseMode: 'HTML',
			text: buildNotificationText({
				kind: notification.kind,
				type: action.type,
				projectName: project.name,
				repositoryFullName: pullRequest.repository.fullName,
				pullRequestNumber: pullRequest.number,
				pullRequestTitle: project.exposePrTitle ? pullRequest.title : null,
				pendingSince: action.pendingSince,
				now,
			}),
		};
	}

	private async recordAttempt(notification: Notification, code: string): Promise<void> {
		await this.notifications.increment({ id: notification.id }, 'attempts', 1);
		await this.notifications.update({ id: notification.id }, { lastErrorCode: code });
	}

	private async finish(notification: Notification, status: NotificationStatus, code: string | null): Promise<void> {
		const delivered = status === NotificationStatus.SENT || status === NotificationStatus.ACCEPTED;
		const attempted = status !== NotificationStatus.CANCELLED;
		await this.notifications.update(
			{ id: notification.id, status: NotificationStatus.PENDING },
			{
				status,
				attempts: notification.attempts + (attempted ? 1 : 0),
				lastErrorCode: code,
				sentAt: delivered ? new Date() : null,
			},
		);
	}
}
