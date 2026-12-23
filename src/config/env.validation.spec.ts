import { generateKeyPairSync } from 'node:crypto';
import { Environment } from './environment.enum.js';
import { InvalidEnvironmentError, validateDatabaseEnv, validateEnv } from './env.validation.js';

const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
	.privateKey.export({ type: 'pkcs8', format: 'pem' })
	.toString();

const validEnv = {
	NODE_ENV: 'development',
	PORT: '3000',
	LOG_LEVEL: 'debug',
	GITHUB_APP_ID: '12345',
	GITHUB_APP_INSTALLATION_ID: '67890',
	GITHUB_APP_PRIVATE_KEY: privateKey,
	GITHUB_WEBHOOK_SECRET: 'segredo-do-webhook',
	GITHUB_APP_CLIENT_ID: 'cliente-oauth',
	GITHUB_APP_CLIENT_SECRET: 'segredo-oauth',
	APP_PUBLIC_URL: 'http://localhost:3000',
	BOT_BACKEND_SERVICE_TOKEN: 'token-de-servico-com-32-caracteres',
	POSTGRES_HOST: '127.0.0.1',
	POSTGRES_USER: 'unect',
	POSTGRES_PASSWORD: 'segredo',
	POSTGRES_DB: 'unect_pr_assistant',
	REDIS_HOST: '127.0.0.1',
};

function captureError(config: Record<string, unknown>): InvalidEnvironmentError {
	try {
		validateEnv(config);
	} catch (error) {
		if (error instanceof InvalidEnvironmentError) {
			return error;
		}
		throw error;
	}
	throw new Error('validateEnv deveria ter falhado');
}

describe('validateEnv', () => {
	it('aceita e converte uma configuração válida', () => {
		const env = validateEnv(validEnv);

		expect(env.NODE_ENV).toBe(Environment.DEVELOPMENT);
		expect(env.PORT).toBe(3000);
		expect(env.LOG_LEVEL).toBe('debug');
	});

	it('usa os padrões de nível de log, fuso horário, regras de branch e reconciliação', () => {
		const env = validateEnv({
			NODE_ENV: 'production',
			PORT: '8080',
			GITHUB_APP_ID: validEnv.GITHUB_APP_ID,
			GITHUB_APP_INSTALLATION_ID: validEnv.GITHUB_APP_INSTALLATION_ID,
			GITHUB_APP_PRIVATE_KEY: privateKey,
			GITHUB_WEBHOOK_SECRET: validEnv.GITHUB_WEBHOOK_SECRET,
			GITHUB_APP_CLIENT_ID: validEnv.GITHUB_APP_CLIENT_ID,
			GITHUB_APP_CLIENT_SECRET: validEnv.GITHUB_APP_CLIENT_SECRET,
			APP_PUBLIC_URL: validEnv.APP_PUBLIC_URL,
			BOT_BACKEND_SERVICE_TOKEN: validEnv.BOT_BACKEND_SERVICE_TOKEN,
			POSTGRES_HOST: validEnv.POSTGRES_HOST,
			POSTGRES_USER: validEnv.POSTGRES_USER,
			POSTGRES_PASSWORD: validEnv.POSTGRES_PASSWORD,
			POSTGRES_DB: validEnv.POSTGRES_DB,
			REDIS_HOST: validEnv.REDIS_HOST,
		});

		expect(env.LOG_LEVEL).toBe('info');
		expect(env.TZ).toBe('America/Sao_Paulo');
		expect(env.GITHUB_READ_BRANCH_RULES).toBe(false);
		expect(env.GITHUB_RATE_LIMIT_RESERVE_RATIO).toBe(0.1);
		expect(env.RECONCILE_INTERVAL_MINUTES).toBe(15);
		expect(env.TELEGRAM_LINK_TOKEN_TTL_MINUTES).toBe(10);
		expect(env).toMatchObject({
			SLA_REVIEW_HOURS: 24,
			SLA_CHANGES_HOURS: 48,
			SLA_BLOCKER_HOURS: 24,
			SLA_MERGE_HOURS: 24,
			NOTIFICATION_REMINDER_HOURS: 24,
			ESCALATION_HOURS: 72,
			BUSINESS_DAYS: '1,2,3,4,5',
			BUSINESS_HOURS_START: '09:00',
			BUSINESS_HOURS_END: '18:00',
			NOTIFICATIONS_PROVIDER: 'mock',
		});
	});

	it('exige a URL e o token do n8n só com o provider n8n', () => {
		const env = validateEnv({
			...validEnv,
			NOTIFICATIONS_PROVIDER: 'n8n',
			N8N_WEBHOOK_URL: 'https://n8n.example.com/webhook/avisos',
			N8N_SERVICE_TOKEN: 'outro-token-de-servico-com-32-caracteres',
		});

		expect(env.N8N_WEBHOOK_URL).toBe('https://n8n.example.com/webhook/avisos');
		expect(captureError({ ...validEnv, NOTIFICATIONS_PROVIDER: 'n8n' }).variables).toEqual([
			expect.stringContaining('N8N_WEBHOOK_URL'),
			expect.stringContaining('N8N_SERVICE_TOKEN'),
		]);
	});

	it('converte os IDs da GitHub App para número', () => {
		const env = validateEnv(validEnv);

		expect(env.GITHUB_APP_ID).toBe(12345);
		expect(env.GITHUB_APP_INSTALLATION_ID).toBe(67890);
	});

	it('aceita a chave privada com quebras de linha escapadas', () => {
		const env = validateEnv({ ...validEnv, GITHUB_APP_PRIVATE_KEY: privateKey.replaceAll('\n', '\\n') });

		expect(env.GITHUB_APP_PRIVATE_KEY).toBe(privateKey);
	});

	it.each([
		['true', true],
		['false', false],
	])('lê GITHUB_READ_BRANCH_RULES=%s como %s', (value, expected) => {
		expect(validateEnv({ ...validEnv, GITHUB_READ_BRANCH_RULES: value }).GITHUB_READ_BRANCH_RULES).toBe(expected);
	});

	it('usa os padrões de nível de log e porta do PostgreSQL', () => {
		const env = validateEnv({
			NODE_ENV: validEnv.NODE_ENV,
			PORT: validEnv.PORT,
			POSTGRES_HOST: validEnv.POSTGRES_HOST,
			POSTGRES_USER: validEnv.POSTGRES_USER,
			POSTGRES_PASSWORD: validEnv.POSTGRES_PASSWORD,
			POSTGRES_DB: validEnv.POSTGRES_DB,
			GITHUB_APP_ID: validEnv.GITHUB_APP_ID,
			GITHUB_APP_INSTALLATION_ID: validEnv.GITHUB_APP_INSTALLATION_ID,
			GITHUB_APP_PRIVATE_KEY: privateKey,
			GITHUB_WEBHOOK_SECRET: validEnv.GITHUB_WEBHOOK_SECRET,
			GITHUB_APP_CLIENT_ID: validEnv.GITHUB_APP_CLIENT_ID,
			GITHUB_APP_CLIENT_SECRET: validEnv.GITHUB_APP_CLIENT_SECRET,
			APP_PUBLIC_URL: validEnv.APP_PUBLIC_URL,
			BOT_BACKEND_SERVICE_TOKEN: validEnv.BOT_BACKEND_SERVICE_TOKEN,
			REDIS_HOST: validEnv.REDIS_HOST,
		});

		expect(env.LOG_LEVEL).toBe('info');
		expect(env.POSTGRES_PORT).toBe(5432);
	});

	it('converte a porta do PostgreSQL para número', () => {
		const env = validateEnv({ ...validEnv, POSTGRES_PORT: '6543' });

		expect(env.POSTGRES_PORT).toBe(6543);
	});

	it('falha sem as variáveis obrigatórias e diz quais faltam', () => {
		const error = captureError({});

		for (const variable of [
			'NODE_ENV',
			'PORT',
			'GITHUB_APP_ID',
			'GITHUB_APP_INSTALLATION_ID',
			'GITHUB_APP_PRIVATE_KEY',
			'GITHUB_WEBHOOK_SECRET',
			'POSTGRES_HOST',
			'POSTGRES_USER',
			'POSTGRES_PASSWORD',
			'POSTGRES_DB',
			'REDIS_HOST',
		]) {
			expect(error.message).toContain(variable);
		}
	});

	it.each([
		['NODE_ENV', { ...validEnv, NODE_ENV: 'staging' }],
		['PORT', { ...validEnv, PORT: 'abc' }],
		['PORT', { ...validEnv, PORT: '70000' }],
		['LOG_LEVEL', { ...validEnv, LOG_LEVEL: 'verbose' }],
		['TZ', { ...validEnv, TZ: 'SAO_PAULO' }],
		['TZ', { ...validEnv, TZ: '' }],
		['GITHUB_APP_ID', { ...validEnv, GITHUB_APP_ID: 'abc' }],
		['GITHUB_APP_PRIVATE_KEY', { ...validEnv, GITHUB_APP_PRIVATE_KEY: 'não é uma chave' }],
		['GITHUB_WEBHOOK_SECRET', { ...validEnv, GITHUB_WEBHOOK_SECRET: '' }],
		['GITHUB_WEBHOOK_SECRET', { ...validEnv, GITHUB_WEBHOOK_SECRET: 'curto' }],
		['GITHUB_READ_BRANCH_RULES', { ...validEnv, GITHUB_READ_BRANCH_RULES: 'sim' }],
		['GITHUB_RATE_LIMIT_RESERVE_RATIO', { ...validEnv, GITHUB_RATE_LIMIT_RESERVE_RATIO: '1' }],
		['RECONCILE_INTERVAL_MINUTES', { ...validEnv, RECONCILE_INTERVAL_MINUTES: '0' }],
		['APP_PUBLIC_URL', { ...validEnv, APP_PUBLIC_URL: 'pr.example.com' }],
		['GITHUB_APP_CLIENT_SECRET', { ...validEnv, GITHUB_APP_CLIENT_SECRET: '' }],
		['BOT_BACKEND_SERVICE_TOKEN', { ...validEnv, BOT_BACKEND_SERVICE_TOKEN: 'curto' }],
		['TELEGRAM_LINK_TOKEN_TTL_MINUTES', { ...validEnv, TELEGRAM_LINK_TOKEN_TTL_MINUTES: '0' }],
		['POSTGRES_HOST', { ...validEnv, POSTGRES_HOST: '' }],
		['POSTGRES_PORT', { ...validEnv, POSTGRES_PORT: '0' }],
		['SLA_REVIEW_HOURS', { ...validEnv, SLA_REVIEW_HOURS: '0' }],
		['NOTIFICATION_REMINDER_HOURS', { ...validEnv, NOTIFICATION_REMINDER_HOURS: 'um dia' }],
		['ESCALATION_HOURS', { ...validEnv, ESCALATION_HOURS: '0' }],
		['BUSINESS_DAYS', { ...validEnv, BUSINESS_DAYS: 'seg,ter' }],
		['BUSINESS_HOURS_START', { ...validEnv, BUSINESS_HOURS_START: '9h' }],
		['BUSINESS_HOURS_END', { ...validEnv, BUSINESS_HOURS_END: '08:00' }],
		['NOTIFICATIONS_PROVIDER', { ...validEnv, NOTIFICATIONS_PROVIDER: 'telegram' }],
		[
			'N8N_SERVICE_TOKEN',
			{
				...validEnv,
				NOTIFICATIONS_PROVIDER: 'n8n',
				N8N_WEBHOOK_URL: 'https://n8n.example.com/webhook/avisos',
				N8N_SERVICE_TOKEN: validEnv.BOT_BACKEND_SERVICE_TOKEN,
			},
		],
		['METRICS_TOKEN', { ...validEnv, METRICS_TOKEN: 'curto' }],
		['METRICS_TOKEN', { ...validEnv, METRICS_TOKEN: validEnv.BOT_BACKEND_SERVICE_TOKEN }],
		['QUEUES_ENABLED', { ...validEnv, QUEUES_ENABLED: 'sim' }],
		['QUEUES_ENABLED', { ...validEnv, NODE_ENV: 'production', QUEUES_ENABLED: 'false' }],
		['REDIS_HOST', { ...validEnv, REDIS_HOST: '' }],
		['REDIS_PORT', { ...validEnv, REDIS_PORT: '0' }],
		['REDIS_DB', { ...validEnv, REDIS_DB: '16' }],
		['REDIS_KEY_PREFIX', { ...validEnv, REDIS_KEY_PREFIX: 'com:dois-pontos' }],
		['REDIS_KEY_PREFIX', { ...validEnv, REDIS_KEY_PREFIX: 'Maiusculo' }],
	])('falha quando %s é inválida', (variable, config) => {
		expect(captureError(config).variables.join(' ')).toContain(variable);
	});

	it('usa os padrões de Redis e filas', () => {
		const env = validateEnv(validEnv);

		expect(env).toMatchObject({
			QUEUES_ENABLED: true,
			REDIS_PORT: 6379,
			REDIS_DB: 0,
			REDIS_KEY_PREFIX: 'unect-pr-assistant',
		});
		expect(env.REDIS_PASSWORD).toBeUndefined();
	});

	it('converte as variáveis de Redis para número', () => {
		const env = validateEnv({
			...validEnv,
			REDIS_PORT: '6380',
			REDIS_DB: '3',
		});

		expect(env).toMatchObject({
			REDIS_PORT: 6380,
			REDIS_DB: 3,
		});
	});

	it('trata REDIS_PASSWORD vazia como ausente', () => {
		expect(validateEnv({ ...validEnv, REDIS_PASSWORD: '' }).REDIS_PASSWORD).toBeUndefined();
		expect(validateEnv({ ...validEnv, REDIS_PASSWORD: 'segredo' }).REDIS_PASSWORD).toBe('segredo');
	});

	it('dispensa o Redis quando as filas estão desligadas fora de produção', () => {
		const env = validateEnv({ ...validEnv, REDIS_HOST: undefined, NODE_ENV: 'test', QUEUES_ENABLED: 'false' });

		expect(env.QUEUES_ENABLED).toBe(false);
		expect(env.REDIS_HOST).toBeUndefined();
	});

	it('exige as filas ligadas em produção', () => {
		const error = captureError({ ...validEnv, NODE_ENV: 'production', QUEUES_ENABLED: 'false' });

		expect(error.message).toContain('QUEUES_ENABLED');
		expect(validateEnv({ ...validEnv, NODE_ENV: 'production', QUEUES_ENABLED: 'true' }).QUEUES_ENABLED).toBe(true);
	});

	it('não repete o valor recebido na mensagem de erro', () => {
		const error = captureError({ ...validEnv, PORT: 'valor-sigiloso', POSTGRES_PORT: 'senha-na-porta' });

		expect(error.message).not.toContain('valor-sigiloso');
		expect(error.message).not.toContain('senha-na-porta');
	});

	it('não repete a chave privada inválida na mensagem de erro', () => {
		const error = captureError({ ...validEnv, GITHUB_APP_PRIVATE_KEY: 'chave-quebrada-sigilosa' });

		expect(error.message).toContain('GITHUB_APP_PRIVATE_KEY');
		expect(error.message).not.toContain('chave-quebrada-sigilosa');
	});
});

describe('validateDatabaseEnv', () => {
	const databaseEnv = {
		POSTGRES_HOST: '127.0.0.1',
		POSTGRES_USER: 'unect',
		POSTGRES_PASSWORD: 'segredo',
		POSTGRES_DB: 'unect_pr_assistant',
	};

	it('aceita só as variáveis do banco, sem as da aplicação e da GitHub App', () => {
		const env = validateDatabaseEnv(databaseEnv);

		expect(env).toMatchObject({ ...databaseEnv, POSTGRES_PORT: 5432 });
	});

	it('falha sem as variáveis do banco e diz só quais faltam', () => {
		let variables = '';
		try {
			validateDatabaseEnv({});
		} catch (error) {
			if (!(error instanceof InvalidEnvironmentError)) {
				throw error;
			}
			variables = error.variables.join(' ');
		}

		expect(variables).toContain('POSTGRES_HOST');
		expect(variables).not.toContain('GITHUB_APP_ID');
		expect(variables).not.toContain('NODE_ENV');
	});
});
