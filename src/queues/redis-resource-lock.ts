import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { LOCK_TTL_SECONDS, ResourceLock, ResourceLockedError } from './resource-lock.js';

const RELEASE_SCRIPT = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export class RedisResourceLock extends ResourceLock {
	constructor(
		private readonly redis: Redis,
		private readonly ttlSeconds = LOCK_TTL_SECONDS,
	) {
		super();
	}

	async runExclusive<T>(key: string, action: () => Promise<T>): Promise<T> {
		const token = randomUUID();
		const acquired = await this.redis.set(key, token, 'EX', this.ttlSeconds, 'NX');
		if (acquired !== 'OK') {
			throw new ResourceLockedError(key);
		}
		try {
			return await action();
		} finally {
			await this.redis.eval(RELEASE_SCRIPT, 1, key, token);
		}
	}
}
