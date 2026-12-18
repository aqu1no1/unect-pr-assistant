import { Redis } from 'ioredis';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

export const REDIS_CONNECT_TIMEOUT_MS = 5_000;

export interface RedisConnectionOptions {
	host: string;
	port: number;
	password?: string;
	db: number;
	keyPrefix: string;
}

export class RedisUnavailableError extends Error {
	constructor(host: string, port: number, reason: string) {
		super(`Redis indisponível em ${host}:${port}: ${reason}`);
		this.name = 'RedisUnavailableError';
	}
}

export async function connectRedis(options: RedisConnectionOptions): Promise<Redis> {
	const client = new Redis({
		host: options.host,
		port: options.port,
		password: options.password,
		db: options.db,
		keyPrefix: `${options.keyPrefix}:`,
		lazyConnect: true,
		connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
		maxRetriesPerRequest: 1,
		retryStrategy: (times) => Math.min(times * 200, 2_000),
	});
	client.on('error', () => undefined);
	try {
		await client.connect();
		await client.ping();
	} catch (error) {
		client.disconnect();
		throw new RedisUnavailableError(
			options.host,
			options.port,
			error instanceof Error ? error.message : String(error),
		);
	}
	return client;
}
