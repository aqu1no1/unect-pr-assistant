import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { RetentionProducer } from './retention.producer.js';

@Injectable()
export class RetentionScheduler implements OnApplicationBootstrap {
	constructor(
		private readonly producer: RetentionProducer,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		if (this.config.get('QUEUES_ENABLED', { infer: true })) {
			await this.producer.scheduleDaily(this.config.get('TZ', { infer: true }));
		}
	}
}
