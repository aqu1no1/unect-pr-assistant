import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { connectRedis } from '@/queues/redis.js';
import { RedisThrottlerStorage } from '@/rate-limit/redis-throttler-storage.js';

const TTL_MS = 60_000;
const LIMIT = 2;
const clients: Redis[] = [];

async function connect(keyPrefix: string): Promise<RedisThrottlerStorage> {
	const redis = await connectRedis({
		host: process.env.REDIS_HOST ?? '127.0.0.1',
		port: Number(process.env.REDIS_PORT ?? 6379),
		password: process.env.REDIS_PASSWORD,
		db: Number(process.env.REDIS_DB ?? 0),
		keyPrefix,
	});
	clients.push(redis);
	return new RedisThrottlerStorage(redis);
}

afterAll(async () => {
	await clients[0].del('rate-limit:chave');
	await Promise.all(clients.map((client) => client.quit()));
});

describe('RedisThrottlerStorage', () => {
	it('soma os acessos de duas instâncias e bloqueia no limite + 1', async () => {
		const keyPrefix = `int-${randomUUID().slice(0, 8)}`;
		const first = await connect(keyPrefix);
		const second = await connect(keyPrefix);

		expect(await first.increment('chave', TTL_MS, LIMIT)).toMatchObject({ totalHits: 1, isBlocked: false });
		expect(await second.increment('chave', TTL_MS, LIMIT)).toMatchObject({ totalHits: 2, isBlocked: false });
		const blocked = await first.increment('chave', TTL_MS, LIMIT);

		expect(blocked).toMatchObject({ totalHits: 3, isBlocked: true });
		expect(blocked.timeToBlockExpire).toBeGreaterThan(0);
		expect(blocked.timeToBlockExpire).toBeLessThanOrEqual(60);
	});
});
