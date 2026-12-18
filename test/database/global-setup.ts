import { DataSource } from 'typeorm';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { loadTestEnv, testDatabaseName } from './test-database.js';

export default async function setup(): Promise<void> {
	const env = loadTestEnv();
	const name = testDatabaseName(env);
	const admin = new DataSource({ ...createDataSourceOptions(env), entities: [], migrations: [], poolSize: 1 });

	await admin.initialize();
	try {
		await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
		await admin.query(`CREATE DATABASE "${name}"`);
	} finally {
		await admin.destroy();
	}
}
