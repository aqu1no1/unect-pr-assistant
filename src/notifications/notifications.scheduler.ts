import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { NotificationsProducer } from './notifications.producer.js';

export const NOTIFICATION_PLANNING_INTERVAL_MS = 15 * 60_000;

@Injectable()
export class NotificationsScheduler implements OnApplicationBootstrap {
	constructor(
		private readonly producer: NotificationsProducer,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		if (this.config.get('QUEUES_ENABLED', { infer: true })) {
			await this.producer.schedulePlanning(NOTIFICATION_PLANNING_INTERVAL_MS);
		}
	}
}
