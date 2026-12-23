import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '@/queues/redis.js';
import { RATE_LIMITS } from './rate-limits.js';
import { RedisThrottlerStorage } from './redis-throttler-storage.js';

@Module({
	imports: [
		ThrottlerModule.forRootAsync({
			inject: [{ token: REDIS_CLIENT, optional: true }],
			useFactory: (redis?: Redis) => ({
				throttlers: RATE_LIMITS,
				storage: redis === undefined ? undefined : new RedisThrottlerStorage(redis),
			}),
		}),
	],
})
export class RateLimitModule {}
