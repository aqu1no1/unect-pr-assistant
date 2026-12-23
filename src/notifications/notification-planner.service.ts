import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Not, type DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import { GLOBAL_ROLES } from '@/auth/global-roles.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { User } from '@/users/entities/user.entity.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { isBusinessTime, nextBusinessTime } from './business-calendar.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationKind } from './enums/notification-kind.enum.js';
import {
	isEscalated,
	notificationDedupKey,
	NO_REMINDERS,
	reminderSequence,
	type ReminderHistory,
	type NotificationSettings,
} from './notification-schedule.js';
import { NOTIFICATION_SETTINGS } from './notification-settings.js';
import { NotificationsProducer } from './notifications.producer.js';

export const PLANNING_BATCH_SIZE = 500;

const NO_ID = '00000000-0000-0000-0000-000000000000';

type PlannedAction = Pick<PendingAction, 'id' | 'type' | 'pendingSince' | 'responsibleKind' | 'responsibleUserId'>;

interface Planned {
	pendingActionId: string;
	recipientUserId: string;
	kind: NotificationKind;
	dedupKey: string;
}

interface InsertedId {
	id: string;
}

interface ReminderHistoryRow {
	pendingActionId: string;
	count: string;
	lastAt: Date | string;
}

const PLANNED_COLUMNS = {
	id: true,
	type: true,
	pendingSince: true,
	responsibleKind: true,
	responsibleUserId: true,
} as const;

@Injectable()
export class NotificationPlanner {
	private readonly logger = new Logger(NotificationPlanner.name);

	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		@Inject(NOTIFICATION_SETTINGS) private readonly settings: NotificationSettings,
		private readonly access: AccessPolicy,
		private readonly producer: NotificationsProducer,
	) {}

	async planNotice(pendingActionId: string, now = new Date()): Promise<void> {
		const action = await this.dataSource.getRepository(PendingAction).findOne({
			where: { id: pendingActionId, status: PendingActionStatus.OPEN },
			select: PLANNED_COLUMNS,
		});
		const recipient = action === null ? null : this.individualRecipient(action);
		if (action === null || recipient === null || !(await this.canReceive(recipient, action.id))) {
			return;
		}
		await this.save(
			[
				{
					pendingActionId: action.id,
					recipientUserId: recipient,
					kind: NotificationKind.NOTICE,
					dedupKey: notificationDedupKey(action.id, 'notice'),
				},
			],
			now,
		);
	}

	async planReminders(now = new Date()): Promise<number> {
		if (!isBusinessTime(now, this.settings.calendar)) {
			return 0;
		}
		const managers = await this.managers();
		let planned = 0;
		let afterId = NO_ID;
		for (;;) {
			const actions = await this.dataSource.getRepository(PendingAction).find({
				where: { status: PendingActionStatus.OPEN, id: MoreThan(afterId) },
				select: PLANNED_COLUMNS,
				order: { id: 'ASC' },
				take: PLANNING_BATCH_SIZE,
			});
			const histories = await this.reminderHistories(actions.map((action) => action.id));
			for (const action of actions) {
				planned += await this.save(
					await this.dueFor(action, managers, now, histories.get(action.id) ?? NO_REMINDERS),
					now,
				);
			}
			if (actions.length < PLANNING_BATCH_SIZE) {
				break;
			}
			afterId = actions[actions.length - 1].id;
		}
		this.logger.log({ planned }, 'Lembretes e escalonamentos planejados');
		return planned;
	}

	private async reminderHistories(pendingActionIds: string[]): Promise<Map<string, ReminderHistory>> {
		const histories = new Map<string, ReminderHistory>();
		if (pendingActionIds.length === 0) {
			return histories;
		}
		const rows: ReminderHistoryRow[] = await this.dataSource
			.getRepository(Notification)
			.createQueryBuilder('notification')
			.select('notification.pending_action_id', 'pendingActionId')
			.addSelect("MAX(CAST(split_part(notification.dedup_key, ':reminder-', 2) AS integer))", 'count')
			.addSelect('MAX(notification.created_at)', 'lastAt')
			.where('notification.pending_action_id IN (:...pendingActionIds)', { pendingActionIds })
			.andWhere('notification.kind = :kind', { kind: NotificationKind.REMINDER })
			.groupBy('notification.pending_action_id')
			.getRawMany();
		for (const row of rows) {
			histories.set(row.pendingActionId, { count: Number(row.count), lastAt: new Date(row.lastAt) });
		}
		return histories;
	}

	private async dueFor(
		action: PlannedAction,
		managers: string[],
		now: Date,
		history: ReminderHistory,
	): Promise<Planned[]> {
		const due: Planned[] = [];
		const recipient = this.individualRecipient(action);
		const sequence = reminderSequence(action, now, this.settings, history);
		if (recipient !== null && sequence !== null && (await this.canReceive(recipient, action.id))) {
			due.push({
				pendingActionId: action.id,
				recipientUserId: recipient,
				kind: NotificationKind.REMINDER,
				dedupKey: notificationDedupKey(action.id, `reminder-${sequence}`),
			});
		}
		if (isEscalated(action, now, this.settings)) {
			for (const manager of managers.filter((id) => id !== recipient)) {
				due.push({
					pendingActionId: action.id,
					recipientUserId: manager,
					kind: NotificationKind.ESCALATION,
					dedupKey: notificationDedupKey(action.id, `escalation-${manager}`),
				});
			}
		}
		return due;
	}

	private individualRecipient(action: PlannedAction): string | null {
		return action.responsibleKind === ResponsibleKind.USER ? action.responsibleUserId : null;
	}

	private async canReceive(userId: string, pendingActionId: string): Promise<boolean> {
		const linked = await this.dataSource
			.getRepository(User)
			.existsBy({ id: userId, status: UserStatus.ACTIVE, telegramUserId: Not(IsNull()) });
		return linked && this.access.canReceivePendingActionNotice(userId, pendingActionId);
	}

	private async managers(): Promise<string[]> {
		const users = await this.dataSource.getRepository(User).find({
			where: { role: In([...GLOBAL_ROLES]), status: UserStatus.ACTIVE, telegramUserId: Not(IsNull()) },
			select: { id: true },
			order: { id: 'ASC' },
		});
		return users.map((user) => user.id);
	}

	private async save(planned: Planned[], now: Date): Promise<number> {
		if (planned.length === 0) {
			return 0;
		}
		const result = await this.dataSource
			.getRepository(Notification)
			.createQueryBuilder()
			.insert()
			.values(planned.map((notification) => ({ id: uuidv7(), ...notification, createdAt: now })))
			.orIgnore()
			.returning(['id'])
			.execute();
		const inserted: InsertedId[] = result.raw;
		const delayMs = nextBusinessTime(now, this.settings.calendar).getTime() - now.getTime();
		for (const { id } of inserted) {
			await this.producer.enqueue(id, delayMs);
		}
		return inserted.length;
	}
}
