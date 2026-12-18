import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DataSource, type MigrationInterface } from 'typeorm';
import { validateEnv, type EnvironmentVariables } from '@/config/env.validation.js';
import { createDataSourceOptions, type DatabaseEnv } from '@/database/data-source-options.js';

const MIGRATIONS_DIR = resolve('src/database/migrations');
const DATABASE_NAME_PATTERN = /^[a-z0-9_]+$/;

type MigrationClass = new () => MigrationInterface;

export function loadTestEnv(): EnvironmentVariables {
	if (existsSync('.env')) {
		process.loadEnvFile('.env');
	}
	return validateEnv({ ...process.env, NODE_ENV: 'test', PORT: '3000' });
}

export function testDatabaseName(env: EnvironmentVariables): string {
	const name = `${env.POSTGRES_DB}_test`;
	if (!DATABASE_NAME_PATTERN.test(name)) {
		throw new Error(`Nome de banco de teste inválido: ${name}`);
	}
	return name;
}

export function migrationFiles(): string[] {
	return readdirSync(MIGRATIONS_DIR)
		.filter((file) => file.endsWith('.ts'))
		.toSorted();
}

function isMigrationClass(value: unknown): value is MigrationClass {
	return typeof value === 'function';
}

async function loadMigrations(): Promise<MigrationClass[]> {
	const modules: unknown[] = await Promise.all(
		migrationFiles().map((file) => import(pathToFileURL(join(MIGRATIONS_DIR, file)).href)),
	);
	return modules
		.flatMap((module) => (typeof module === 'object' && module !== null ? Object.values(module) : []))
		.filter(isMigrationClass);
}

function testDatabaseEnv(env: EnvironmentVariables): DatabaseEnv {
	return {
		POSTGRES_HOST: env.POSTGRES_HOST,
		POSTGRES_PORT: env.POSTGRES_PORT,
		POSTGRES_USER: env.POSTGRES_USER,
		POSTGRES_PASSWORD: env.POSTGRES_PASSWORD,
		POSTGRES_DB: testDatabaseName(env),
		POSTGRES_POOL_SIZE: 2,
	};
}

export async function createTestDataSource(): Promise<DataSource> {
	const env = loadTestEnv();
	const dataSource = new DataSource({
		...createDataSourceOptions(testDatabaseEnv(env)),
		migrations: await loadMigrations(),
	});
	return dataSource.initialize();
}

export async function resetSchema(dataSource: DataSource): Promise<void> {
	await dataSource.dropDatabase();
	await dataSource.runMigrations();
}
