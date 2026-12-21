import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { PrSyncProducer } from './pr-sync.producer.js';

const MINUTE_MS = 60_000;

@Injectable()
export class PrSyncScheduler implements OnApplicationBootstrap {
	constructor(
		private readonly producer: PrSyncProducer,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async onApplicationBootstrap(): Promise<void> {
		if (this.config.get('QUEUES_ENABLED', { infer: true })) {
			const minutes = this.config.get('RECONCILE_INTERVAL_MINUTES', { infer: true });
			await this.producer.scheduleReconciliation(minutes * MINUTE_MS);
		}
	}
}
