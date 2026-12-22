import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { UnrecoverableError, type Job } from 'bullmq';
import type { Repository } from 'typeorm';
import { isLastAttempt, jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import { Notification } from './entities/notification.entity.js';
import {
	isNotificationJobData,
	NotificationJob,
	type NotificationJobData,
	type NotificationsJobData,
} from './enums/notification-job.enum.js';
import { NotificationStatus } from './enums/notification-status.enum.js';
import {
	DeliveryOutcomeUnknownError,
	NOTIFICATION_SENDER,
	type NotificationSender,
} from './notification-sender.port.js';

export const NOTIFICATIONS_CONCURRENCY = 1;

export const NOTIFICATIONS_RATE_LIMIT = { max: 1, duration: 1_000 };

@Processor(Queue.NOTIFICATIONS, { concurrency: NOTIFICATIONS_CONCURRENCY, limiter: NOTIFICATIONS_RATE_LIMIT })
export class NotificationsProcessor extends WorkerHost {
	private readonly logger = new Logger(NotificationsProcessor.name);

	constructor(
		@Inject(NOTIFICATION_SENDER) private readonly sender: NotificationSender,
		@InjectRepository(Notification) private readonly notifications: Repository<Notification>,
	) {
		super();
	}

	async process(job: QueueJob<NotificationsJobData>, token?: string): Promise<void> {
		await runJob(job, token, async () => {
			switch (jobName(Object.values(NotificationJob), job)) {
				case NotificationJob.SEND:
					if (!isNotificationJobData(job.data)) {
						throw new UnrecoverableError(`Job ${NotificationJob.SEND} sem notificationId`);
					}
					await this.send(job.data, isLastAttempt(job));
					return;
				case NotificationJob.PLAN:
					await this.sender.plan({
						correlationId: job.data.correlationId,
						isLastAttempt: isLastAttempt(job),
					});
					return;
			}
		});
	}

	@OnWorkerEvent('failed')
	onFailed(job: Job | undefined, error: Error): void {
		logFailedJob(this.logger, job, error);
	}

	private async send({ notificationId, correlationId }: NotificationJobData, lastAttempt: boolean): Promise<void> {
		try {
			await this.sender.send(notificationId, { correlationId, isLastAttempt: lastAttempt });
		} catch (error) {
			if (!(error instanceof DeliveryOutcomeUnknownError)) {
				throw error;
			}
			await this.notifications.update(
				{ id: notificationId, status: NotificationStatus.PENDING },
				{ status: NotificationStatus.UNKNOWN },
			);
			throw new UnrecoverableError(error.message);
		}
	}
}
