import { getQueueToken } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { HealthIndicatorService, TypeOrmHealthIndicator, type HealthIndicatorFunction } from '@nestjs/terminus';
import type { Queue as BullQueue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { Queue } from '@/queues/queue.enum.js';
import { REDIS_CLIENT } from '@/queues/redis.js';

export const DEPENDENCY_TIMEOUT_MS = 1_500;

@Injectable()
export class DependencyHealth {
	constructor(
		private readonly indicators: HealthIndicatorService,
		private readonly database: TypeOrmHealthIndicator,
		private readonly config: ConfigService<EnvironmentVariables, true>,
		private readonly moduleRef: ModuleRef,
	) {}

	checks(): HealthIndicatorFunction[] {
		const checks: HealthIndicatorFunction[] = [
			() => this.database.pingCheck('database').withTimeout(DEPENDENCY_TIMEOUT_MS),
		];
		if (this.config.get('QUEUES_ENABLED', { infer: true })) {
			checks.push(
				() => this.redis(),
				() => this.queues(),
			);
		}
		return checks;
	}

	private redis() {
		const client = this.moduleRef.get<Redis>(REDIS_CLIENT, { strict: false });
		return this.indicators
			.check('redis')
			.attempt(async () => {
				await client.ping();
			})
			.withTimeout(DEPENDENCY_TIMEOUT_MS);
	}

	private queues() {
		return this.indicators
			.check('queues')
			.attempt(async () => {
				await Promise.all(
					Object.values(Queue).map((name) =>
						this.moduleRef.get<BullQueue>(getQueueToken(name), { strict: false }).getJobCounts('failed'),
					),
				);
			})
			.withTimeout(DEPENDENCY_TIMEOUT_MS);
	}
}
