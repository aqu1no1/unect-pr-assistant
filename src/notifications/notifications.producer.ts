import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue as BullQueue } from 'bullmq';
import { Queue } from '@/queues/queue.enum.js';
import { NotificationJob, type NotificationJobData } from './enums/notification-job.enum.js';

export function notificationJobId(notificationId: string): string {
	return `notification-${notificationId}`;
}

@Injectable()
export class NotificationsProducer {
	constructor(@InjectQueue(Queue.NOTIFICATIONS) private readonly queue: BullQueue) {}

	async enqueue(notificationId: string): Promise<void> {
		await this.queue.add(
			NotificationJob.SEND,
			{ notificationId, correlationId: notificationId } satisfies NotificationJobData,
			{ jobId: notificationJobId(notificationId) },
		);
	}
}
