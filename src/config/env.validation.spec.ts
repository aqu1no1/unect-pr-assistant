import { Environment } from './environment.enum.js';
import { InvalidEnvironmentError, validateEnv } from './env.validation.js';

const validEnv = { NODE_ENV: 'development', PORT: '3000', LOG_LEVEL: 'debug' };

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

	it('usa info como nível de log padrão', () => {
		const env = validateEnv({ NODE_ENV: 'production', PORT: '8080' });

		expect(env.LOG_LEVEL).toBe('info');
	});

	it('falha sem as variáveis obrigatórias e diz quais faltam', () => {
		const error = captureError({});

		expect(error.message).toContain('NODE_ENV');
		expect(error.message).toContain('PORT');
	});

	it.each([
		['NODE_ENV', { ...validEnv, NODE_ENV: 'staging' }],
		['PORT', { ...validEnv, PORT: 'abc' }],
		['PORT', { ...validEnv, PORT: '70000' }],
		['LOG_LEVEL', { ...validEnv, LOG_LEVEL: 'verbose' }],
	])('falha quando %s é inválida', (variable, config) => {
		expect(captureError(config).variables.join(' ')).toContain(variable);
	});

	it('não repete o valor recebido na mensagem de erro', () => {
		const error = captureError({ ...validEnv, PORT: 'valor-sigiloso' });

		expect(error.message).not.toContain('valor-sigiloso');
	});
});
