import { generateKeyPairSync } from 'node:crypto';
import { Environment } from './environment.enum.js';
import { InvalidEnvironmentError, validateEnv } from './env.validation.js';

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

	it('falha sem as variáveis obrigatórias e diz quais faltam', () => {
		const error = captureError({});

		for (const variable of [
			'NODE_ENV',
			'PORT',
			'GITHUB_APP_ID',
			'GITHUB_APP_INSTALLATION_ID',
			'GITHUB_APP_PRIVATE_KEY',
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
	])('falha quando %s é inválida', (variable, config) => {
		expect(captureError(config).variables.join(' ')).toContain(variable);
	});

	it('não repete o valor recebido na mensagem de erro', () => {
		const error = captureError({ ...validEnv, PORT: 'valor-sigiloso' });

		expect(error.message).not.toContain('valor-sigiloso');
	});

	it('não repete a chave privada inválida na mensagem de erro', () => {
		const error = captureError({ ...validEnv, GITHUB_APP_PRIVATE_KEY: 'chave-quebrada-sigilosa' });

		expect(error.message).toContain('GITHUB_APP_PRIVATE_KEY');
		expect(error.message).not.toContain('chave-quebrada-sigilosa');
	});
});
