import { randomUUID } from 'node:crypto';
import { Global, Module, type DynamicModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { configureApp } from '@/app.setup.js';
import { validateEnv } from '@/config/env.validation.js';
import { LoggerModule } from '@/logger/logger.module.js';
import { connectRedis, REDIS_CLIENT } from '@/queues/redis.js';
import { RateLimitModule } from '@/rate-limit/rate-limit.module.js';
import { GITHUB_WEBHOOK_RATE_LIMIT } from '@/rate-limit/rate-limits.js';
import { GithubWebhookController } from '@/webhooks/github-webhook.controller.js';
import { GithubWebhookService } from '@/webhooks/github-webhook.service.js';

const KEY_PREFIX = `int-${randomUUID().slice(0, 8)}:`;

@Global()
@Module({})
class SharedRedisModule {
	static register(redis: Redis): DynamicModule {
		return {
			module: SharedRedisModule,
			providers: [{ provide: REDIS_CLIENT, useValue: redis }],
			exports: [REDIS_CLIENT],
		};
	}
}

const clients: Redis[] = [];
const apps: NestExpressApplication[] = [];

async function startReplica(): Promise<NestExpressApplication> {
	const redis = await connectRedis({
		host: process.env.REDIS_HOST ?? '127.0.0.1',
		port: Number(process.env.REDIS_PORT ?? 6379),
		password: process.env.REDIS_PASSWORD,
		db: Number(process.env.REDIS_DB ?? 0),
		keyPrefix: KEY_PREFIX,
	});
	clients.push(redis);
	const moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			LoggerModule,
			SharedRedisModule.register(redis),
			RateLimitModule,
		],
		controllers: [GithubWebhookController],
		providers: [{ provide: GithubWebhookService, useValue: {} }],
	}).compile();
	const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
	configureApp(app);
	await app.init();
	apps.push(app);
	return app;
}

function deliver(app: NestExpressApplication, ip: string) {
	return request(app.getHttpServer())
		.post('/webhooks/github')
		.set({ 'content-type': 'application/json', 'x-forwarded-for': ip })
		.send('{}');
}

afterAll(async () => {
	await Promise.all(apps.map((app) => app.close()));
	const keys = await clients[0].keys(`${KEY_PREFIX}*`);
	if (keys.length > 0) {
		await clients[0].del(...keys.map((key) => key.slice(KEY_PREFIX.length)));
	}
	await Promise.all(clients.map((client) => client.quit()));
});

it('conta o webhook por IP real entre duas réplicas e bloqueia no limite + 1', async () => {
	const first = await startReplica();
	const second = await startReplica();
	const ip = '198.51.100.7';
	const half = GITHUB_WEBHOOK_RATE_LIMIT.limit / 2;

	for (let hit = 0; hit < half; hit += 1) {
		await deliver(first, ip).expect(401);
		await deliver(second, ip).expect(401);
	}

	await deliver(first, ip).expect(429);
	await deliver(second, ip).expect(429);
	await deliver(first, '198.51.100.8').expect(401);
}, 60_000);
