import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';

if (existsSync('.env')) {
	process.loadEnvFile('.env');
}

process.env.NODE_ENV = 'test';
process.env.PORT = '3000';
process.env.LOG_LEVEL = 'silent';
process.env.GITHUB_APP_ID = '1';
process.env.GITHUB_APP_INSTALLATION_ID = '1';
process.env.GITHUB_APP_PRIVATE_KEY = generateKeyPairSync('rsa', { modulusLength: 2048 })
	.privateKey.export({ type: 'pkcs8', format: 'pem' })
	.toString();
process.env.GITHUB_WEBHOOK_SECRET = 'segredo-de-teste-do-webhook';
process.env.QUEUES_ENABLED = 'false';
process.env.REDIS_HOST ??= '127.0.0.1';
