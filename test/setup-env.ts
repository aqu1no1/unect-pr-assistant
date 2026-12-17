import { existsSync } from 'node:fs';

if (existsSync('.env')) {
	process.loadEnvFile('.env');
}

process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.LOG_LEVEL = 'silent';
