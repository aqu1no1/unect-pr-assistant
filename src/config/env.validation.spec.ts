import { Environment } from './environment.enum.js';
import { InvalidEnvironmentError, validateEnv } from './env.validation.js';

const validEnv = {
	NODE_ENV: 'development',
	PORT: '3000',
	LOG_LEVEL: 'debug',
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

	it('usa os padrões de nível de log, porta e pool do PostgreSQL', () => {
		const env = validateEnv({
			NODE_ENV: validEnv.NODE_ENV,
			PORT: validEnv.PORT,
			POSTGRES_HOST: validEnv.POSTGRES_HOST,
			POSTGRES_USER: validEnv.POSTGRES_USER,
			POSTGRES_PASSWORD: validEnv.POSTGRES_PASSWORD,
			POSTGRES_DB: validEnv.POSTGRES_DB,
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
});
