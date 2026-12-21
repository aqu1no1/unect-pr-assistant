import type { ThrottlerStorage } from '@nestjs/throttler';
import type { Redis } from 'ioredis';

const INCREMENT_SCRIPT = `local hits = redis.call('incr', KEYS[1])
if hits == 1 then redis.call('pexpire', KEYS[1], ARGV[1]) end
return { hits, redis.call('pttl', KEYS[1]) }`;

function isCount(value: unknown): value is [number, number] {
	return Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === 'number');
}

export class RedisThrottlerStorage implements ThrottlerStorage {
	constructor(private readonly redis: Redis) {}

	async increment(key: string, ttl: number, limit: number): ReturnType<ThrottlerStorage['increment']> {
		const result: unknown = await this.redis.eval(INCREMENT_SCRIPT, 1, `rate-limit:${key}`, ttl);
		if (!isCount(result)) {
			throw new Error('Resposta inesperada do Redis no rate limit');
		}
		const [totalHits, remainingMs] = result;
		const seconds = Math.max(Math.ceil(remainingMs / 1000), 0);
		return { totalHits, timeToExpire: seconds, isBlocked: totalHits > limit, timeToBlockExpire: seconds };
	}
}
