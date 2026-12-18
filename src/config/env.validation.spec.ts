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
	POSTGRES_HOST: '127.0.0.1',
	POSTGRES_USER: 'unect',
	POSTGRES_PASSWORD: 'segredo',
	POSTGRES_DB: 'unect_pr_assistant',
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

	it('usa os padrões de nível de log, URL da API e leitura de regras de branch', () => {
		const env = validateEnv({
			NODE_ENV: 'production',
			PORT: '8080',
			GITHUB_APP_ID: validEnv.GITHUB_APP_ID,
			GITHUB_APP_INSTALLATION_ID: validEnv.GITHUB_APP_INSTALLATION_ID,
			GITHUB_APP_PRIVATE_KEY: privateKey,
			POSTGRES_HOST: validEnv.POSTGRES_HOST,
			POSTGRES_USER: validEnv.POSTGRES_USER,
			POSTGRES_PASSWORD: validEnv.POSTGRES_PASSWORD,
			POSTGRES_DB: validEnv.POSTGRES_DB,
		});

		expect(env.LOG_LEVEL).toBe('info');
		expect(env.GITHUB_API_URL).toBe('https://api.github.com');
		expect(env.GITHUB_READ_BRANCH_RULES).toBe(false);
		expect(env.GITHUB_REQUEST_TIMEOUT_MS).toBe(10000);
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

	it('usa os padrões de nível de log, porta e pool do PostgreSQL', () => {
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
		});

		expect(env.LOG_LEVEL).toBe('info');
		expect(env.POSTGRES_PORT).toBe(5432);
		expect(env.POSTGRES_POOL_SIZE).toBe(10);
	});

	it('converte porta e pool do PostgreSQL para número', () => {
		const env = validateEnv({ ...validEnv, POSTGRES_PORT: '6543', POSTGRES_POOL_SIZE: '4' });

		expect(env.POSTGRES_PORT).toBe(6543);
		expect(env.POSTGRES_POOL_SIZE).toBe(4);
	});

	it('falha sem as variáveis obrigatórias e diz quais faltam', () => {
		const error = captureError({});

		for (const variable of [
			'NODE_ENV',
			'PORT',
			'GITHUB_APP_ID',
			'GITHUB_APP_INSTALLATION_ID',
			'GITHUB_APP_PRIVATE_KEY',
			'POSTGRES_HOST',
			'POSTGRES_USER',
			'POSTGRES_PASSWORD',
			'POSTGRES_DB',
		]) {
			expect(error.message).toContain(variable);
		}
	});

	it.each([
		['NODE_ENV', { ...validEnv, NODE_ENV: 'staging' }],
		['PORT', { ...validEnv, PORT: 'abc' }],
		['PORT', { ...validEnv, PORT: '70000' }],
		['LOG_LEVEL', { ...validEnv, LOG_LEVEL: 'verbose' }],
		['GITHUB_APP_ID', { ...validEnv, GITHUB_APP_ID: 'abc' }],
		['GITHUB_APP_PRIVATE_KEY', { ...validEnv, GITHUB_APP_PRIVATE_KEY: 'não é uma chave' }],
		['GITHUB_API_URL', { ...validEnv, GITHUB_API_URL: 'http://api.github.com' }],
		['GITHUB_READ_BRANCH_RULES', { ...validEnv, GITHUB_READ_BRANCH_RULES: 'sim' }],
		['GITHUB_REQUEST_TIMEOUT_MS', { ...validEnv, GITHUB_REQUEST_TIMEOUT_MS: '500' }],
		['GITHUB_REQUEST_TIMEOUT_MS', { ...validEnv, GITHUB_REQUEST_TIMEOUT_MS: '120000' }],
		['POSTGRES_HOST', { ...validEnv, POSTGRES_HOST: '' }],
		['POSTGRES_PORT', { ...validEnv, POSTGRES_PORT: '0' }],
		['POSTGRES_POOL_SIZE', { ...validEnv, POSTGRES_POOL_SIZE: '500' }],
	])('falha quando %s é inválida', (variable, config) => {
		expect(captureError(config).variables.join(' ')).toContain(variable);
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

		expect(env).toMatchObject({ ...databaseEnv, POSTGRES_PORT: 5432, POSTGRES_POOL_SIZE: 10 });
	});

	it('falha sem as variáveis do banco e diz só quais faltam', () => {
		let error: unknown;
		try {
			validateDatabaseEnv({});
		} catch (caught) {
			error = caught;
		}

		expect(error).toBeInstanceOf(InvalidEnvironmentError);
		const variables = (error as InvalidEnvironmentError).variables.join(' ');
		expect(variables).toContain('POSTGRES_HOST');
		expect(variables).not.toContain('GITHUB_APP_ID');
		expect(variables).not.toContain('NODE_ENV');
	});
});
