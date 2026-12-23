import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { DataSource } from 'typeorm';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseName } from '@test/database/test-database.js';

export const SERVICE_TOKEN = 'token-de-servico-usado-so-nos-testes';

export interface AppUnderTest {
	app: NestExpressApplication;
	dataSource: DataSource;
	close: () => Promise<void>;
}

export async function startApp(): Promise<AppUnderTest> {
	const dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	process.env.POSTGRES_DB = testDatabaseName(loadTestEnv());
	const { AppModule } = await import('@/app.module.js');
	const { configureApp } = await import('@/app.setup.js');
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
	configureApp(app);
	await app.init();
	return {
		app,
		dataSource,
		close: async () => {
			await app.close();
			await dataSource.destroy();
		},
	};
}

export function asTelegramUser(telegramUserId: string): Record<string, string> {
	return { authorization: `Bearer ${SERVICE_TOKEN}`, 'x-telegram-user-id': telegramUserId };
}
