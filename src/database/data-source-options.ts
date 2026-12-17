import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { ENTITIES } from './entities.js';

export type DatabaseEnv = Pick<
	EnvironmentVariables,
	'POSTGRES_HOST' | 'POSTGRES_PORT' | 'POSTGRES_USER' | 'POSTGRES_PASSWORD' | 'POSTGRES_DB' | 'POSTGRES_POOL_SIZE'
>;

export const MIGRATIONS_GLOB = join(import.meta.dirname, 'migrations', '*.js');

type PostgresDataSourceOptions = Extract<DataSourceOptions, { type: 'postgres' }>;

export function createDataSourceOptions(env: DatabaseEnv): PostgresDataSourceOptions {
	return {
		type: 'postgres',
		host: env.POSTGRES_HOST,
		port: env.POSTGRES_PORT,
		username: env.POSTGRES_USER,
		password: env.POSTGRES_PASSWORD,
		database: env.POSTGRES_DB,
		poolSize: env.POSTGRES_POOL_SIZE,
		applicationName: 'unect-pr-assistant',
		entities: ENTITIES,
		migrations: [MIGRATIONS_GLOB],
		migrationsTransactionMode: 'each',
		migrationsRun: false,
		synchronize: false,
		dropSchema: false,
		logging: false,
	};
}
