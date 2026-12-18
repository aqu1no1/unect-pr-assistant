import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, type Repository } from 'typeorm';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { NotificationsProducer } from '@/notifications/notifications.producer.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { WebhookEventStatus } from '@/webhooks/enums/webhook-event-status.enum.js';
import { GithubEventsProducer } from '@/webhooks/github-events.producer.js';

export const REHYDRATION_BATCH_SIZE = 500;

const NO_ID = '00000000-0000-0000-0000-000000000000';

async function forEachBatch<T extends { id: string }>(
	load: (afterId: string) => Promise<T[]>,
	handle: (row: T) => Promise<void>,
): Promise<number> {
	let total = 0;
	let afterId = NO_ID;
	for (;;) {
		const rows = await load(afterId);
		for (const row of rows) {
			await handle(row);
		}
		total += rows.length;
		if (rows.length < REHYDRATION_BATCH_SIZE) {
			return total;
		}
		afterId = rows[rows.length - 1].id;
	}
}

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
			(afterId) =>
				this.webhookEvents.find({
					where: { status: WebhookEventStatus.RECEIVED, id: MoreThan(afterId) },
					select: { id: true, deliveryId: true },
					order: { id: 'ASC' },
					take: REHYDRATION_BATCH_SIZE,
				}),
			(event) => this.githubEvents.enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId }),
		);
		const notifications = await forEachBatch(
			(afterId) =>
				this.notifications.find({
					where: { status: NotificationStatus.PENDING, id: MoreThan(afterId) },
					select: { id: true },
					order: { id: 'ASC' },
					take: REHYDRATION_BATCH_SIZE,
				}),
			(notification) => this.notificationsProducer.enqueue(notification.id),
		);
		this.logger.log({ webhookEvents, notifications }, 'Filas reidratadas a partir do banco');
	}
}
