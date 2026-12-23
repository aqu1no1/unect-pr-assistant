import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue as BullQueue } from 'bullmq';
import { Queue } from '@/queues/queue.enum.js';
import { requeue } from '@/queues/requeue.js';
import { DISCARD_WHEN_DONE } from '@/queues/job-options.js';
import {
	NotificationJob,
	type NotificationJobData,
	type PlanNotificationsJobData,
} from './enums/notification-job.enum.js';

export const PLAN_NOTIFICATIONS_SCHEDULER_ID = 'plan-notifications';

export function notificationJobId(notificationId: string): string {
	return `notification-${notificationId}`;
}

@Injectable()
export class NotificationsProducer {
	constructor(@InjectQueue(Queue.NOTIFICATIONS) private readonly queue: BullQueue) {}

	async enqueue(notificationId: string, delayMs = 0): Promise<void> {
		await this.queue.add(
			NotificationJob.SEND,
			{ notificationId, correlationId: notificationId } satisfies NotificationJobData,
			{ jobId: notificationJobId(notificationId), delay: delayMs },
		);
	}

	async requeue(notificationId: string): Promise<void> {
		await requeue(
			this.queue,
			NotificationJob.SEND,
			{ notificationId, correlationId: notificationId } satisfies NotificationJobData,
			{ jobId: notificationJobId(notificationId) },
		);
	}

	async schedulePlanning(everyMs: number): Promise<void> {
		await this.queue.upsertJobScheduler(
			PLAN_NOTIFICATIONS_SCHEDULER_ID,
			{ every: everyMs },
			{
				name: NotificationJob.PLAN,
				data: { correlationId: PLAN_NOTIFICATIONS_SCHEDULER_ID } satisfies PlanNotificationsJobData,
				opts: DISCARD_WHEN_DONE,
			},
		);
	}
}
