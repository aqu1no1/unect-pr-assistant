import { createDataSourceOptions, type DatabaseEnv } from './data-source-options.js';
import { ENTITIES } from './entities.js';

const env: DatabaseEnv = {
	POSTGRES_HOST: 'db.interno',
	POSTGRES_PORT: 6543,
	POSTGRES_USER: 'unect',
	POSTGRES_PASSWORD: 'segredo',
	POSTGRES_DB: 'unect_pr_assistant',
	POSTGRES_POOL_SIZE: 4,
};

describe('createDataSourceOptions', () => {
	it('conecta no PostgreSQL com as variáveis validadas', () => {
		expect(createDataSourceOptions(env)).toMatchObject({
			type: 'postgres',
			host: 'db.interno',
			port: 6543,
			username: 'unect',
			password: 'segredo',
			database: 'unect_pr_assistant',
			poolSize: 4,
		});
	});

	it('nunca sincroniza nem apaga o schema e não roda migrations no boot', () => {
		const options = createDataSourceOptions(env);

		expect(options.synchronize).toBe(false);
		expect(options.dropSchema).toBe(false);
		expect(options.migrationsRun).toBe(false);
	});

	it('roda cada migration na própria transação', () => {
		expect(createDataSourceOptions(env).migrationsTransactionMode).toBe('each');
	});

	it('carrega todas as entities e as migrations compiladas', () => {
		const options = createDataSourceOptions(env);

		expect(options.entities).toEqual(ENTITIES);
		expect(options.migrations).toEqual([expect.stringMatching(/database\/migrations\/\*\.js$/)]);
	});
});
