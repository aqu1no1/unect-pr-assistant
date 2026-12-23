import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, type Repository } from 'typeorm';
import { forEachBatch } from '@/common/batches.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { NotificationsProducer } from '@/notifications/notifications.producer.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { WebhookEventStatus } from '@/webhooks/enums/webhook-event-status.enum.js';
import { GithubEventsProducer } from '@/webhooks/github-events.producer.js';

export const REHYDRATION_BATCH_SIZE = 500;

@Injectable()
export class QueueRehydrator implements OnApplicationBootstrap {
	private readonly logger = new Logger(QueueRehydrator.name);

	constructor(
		@InjectRepository(WebhookEvent) private readonly webhookEvents: Repository<WebhookEvent>,
		@InjectRepository(Notification) private readonly notifications: Repository<Notification>,
		private readonly githubEvents: GithubEventsProducer,
		private readonly notificationsProducer: NotificationsProducer,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		await this.rehydrate();
	}

	async rehydrate(): Promise<void> {
		const webhookEvents = await forEachBatch(
			REHYDRATION_BATCH_SIZE,
			(afterId) =>
				this.webhookEvents.find({
					where: { status: WebhookEventStatus.RECEIVED, id: MoreThan(afterId) },
					select: { id: true, deliveryId: true },
					order: { id: 'ASC' },
					take: REHYDRATION_BATCH_SIZE,
				}),
			async (rows) => {
				for (const event of rows) {
					await this.githubEvents.requeue({ webhookEventId: event.id, deliveryId: event.deliveryId });
				}
			},
		);
		const notifications = await forEachBatch(
			REHYDRATION_BATCH_SIZE,
			(afterId) =>
				this.notifications.find({
					where: { status: NotificationStatus.PENDING, id: MoreThan(afterId) },
					select: { id: true },
					order: { id: 'ASC' },
					take: REHYDRATION_BATCH_SIZE,
				}),
			async (rows) => {
				for (const notification of rows) {
					await this.notificationsProducer.requeue(notification.id);
				}
			},
		);
		this.logger.log({ webhookEvents, notifications }, 'Filas reidratadas a partir do banco');
	}
}
