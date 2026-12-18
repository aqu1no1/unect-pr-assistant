import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Global, Inject, Injectable, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { ConditionalModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Redis } from 'ioredis';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationsProducer } from '@/notifications/notifications.producer.js';
import { PrSyncProducer } from '@/pull-requests/pr-sync.producer.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { GithubEventsProducer } from '@/webhooks/github-events.producer.js';
import { DisabledQueue } from './disabled-queue.js';
import { InMemoryResourceLock } from './in-memory-resource-lock.js';
import { defaultJobOptions } from './job-options.js';
import { Queue } from './queue.enum.js';
import { QueueRehydrator } from './queue-rehydrator.js';
import { queuesEnabled } from './queues-enabled.js';
import { RedisResourceLock } from './redis-resource-lock.js';
import { connectRedis, REDIS_CLIENT } from './redis.js';
import { ResourceLock } from './resource-lock.js';

const QUEUES = Object.values(Queue);

const PRODUCERS = [GithubEventsProducer, PrSyncProducer, NotificationsProducer];

const registeredQueues = BullModule.registerQueue(...QUEUES.map((name) => ({ name })));

type Config = ConfigService<EnvironmentVariables, true>;

function redisOptions(config: Config) {
	return {
		host: config.get('REDIS_HOST', { infer: true }),
		port: config.get('REDIS_PORT', { infer: true }),
		password: config.get('REDIS_PASSWORD', { infer: true }),
		db: config.get('REDIS_DB', { infer: true }),
	};
}

@Injectable()
class RedisShutdown implements OnApplicationShutdown {
	constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

	async onApplicationShutdown(): Promise<void> {
		await this.redis.quit();
	}
}

@Global()
@Module({
	imports: [
		BullModule.forRootAsync({
			inject: [ConfigService],
			useFactory: (config: Config) => ({
				connection: { ...redisOptions(config), maxRetriesPerRequest: null },
				prefix: config.get('REDIS_KEY_PREFIX', { infer: true }),
				defaultJobOptions: defaultJobOptions({
					attempts: config.get('QUEUE_JOB_ATTEMPTS', { infer: true }),
					backoffDelayMs: config.get('QUEUE_BACKOFF_DELAY_MS', { infer: true }),
				}),
			}),
		}),
		registeredQueues,
		TypeOrmModule.forFeature([WebhookEvent, Notification]),
	],
	providers: [
		{
			provide: REDIS_CLIENT,
			inject: [ConfigService],
			useFactory: (config: Config): Promise<Redis> =>
				connectRedis({ ...redisOptions(config), keyPrefix: config.get('REDIS_KEY_PREFIX', { infer: true }) }),
		},
		RedisShutdown,
		{ provide: ResourceLock, inject: [REDIS_CLIENT], useFactory: (redis: Redis) => new RedisResourceLock(redis) },
		...PRODUCERS,
		QueueRehydrator,
	],
	exports: [registeredQueues, REDIS_CLIENT, ResourceLock, ...PRODUCERS],
})
class EnabledQueuesModule {}

@Global()
@Module({
	providers: [
		...QUEUES.map((name) => ({ provide: getQueueToken(name), useValue: new DisabledQueue(name) })),
		{ provide: ResourceLock, useClass: InMemoryResourceLock },
		...PRODUCERS,
	],
	exports: [...QUEUES.map((name) => getQueueToken(name)), ResourceLock, ...PRODUCERS],
})
class DisabledQueuesModule {}

@Module({})
export class QueuesModule {
	static forRoot(): DynamicModule {
		return {
			module: QueuesModule,
			imports: [
				ConditionalModule.registerWhen(EnabledQueuesModule, queuesEnabled, { debug: false }),
				ConditionalModule.registerWhen(DisabledQueuesModule, (env) => !queuesEnabled(env), { debug: false }),
			],
		};
	}
}
