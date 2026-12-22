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
process.env.GITHUB_APP_CLIENT_ID = 'cliente-de-teste';
process.env.GITHUB_APP_CLIENT_SECRET = 'segredo-oauth-de-teste';
process.env.APP_PUBLIC_URL = 'https://pr.example.com';
process.env.BOT_BACKEND_SERVICE_TOKEN = 'token-de-servico-usado-so-nos-testes';
process.env.TELEGRAM_LINK_TOKEN_TTL_MINUTES = '10';
process.env.QUEUES_ENABLED = 'false';
process.env.REDIS_HOST ??= '127.0.0.1';
process.env.NOTIFICATIONS_PROVIDER = 'mock';
