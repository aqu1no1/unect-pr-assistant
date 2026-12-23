import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '@/app.module.js';
import { configureApp } from '@/app.setup.js';
import { REQUEST_ID_HEADER } from '@/logger/pino-options.js';

describe('Health (e2e)', () => {
	let app: NestExpressApplication;

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
		app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
		configureApp(app);
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	it('GET /health responde 200 com status ok', async () => {
		const response = await request(app.getHttpServer()).get('/health').expect(200);

		expect(response.body).toMatchObject({ status: 'ok' });
	});

	it('deixa as métricas desligadas sem METRICS_TOKEN', async () => {
		await request(app.getHttpServer()).get('/metrics').expect(404);
	});

	it('mantém o health fora do prefixo da API', async () => {
		await request(app.getHttpServer()).get('/api/health').expect(404);
	});

	it('devolve um request id em toda resposta', async () => {
		const response = await request(app.getHttpServer()).get('/health');

		expect(response.headers[REQUEST_ID_HEADER]).toBeDefined();
	});

	it('não expõe o framework no header x-powered-by', async () => {
		const response = await request(app.getHttpServer()).get('/health');

		expect(response.headers['x-powered-by']).toBeUndefined();
	});

	it('recusa corpo JSON acima do limite', async () => {
		const oversized = { data: 'x'.repeat(2 * 1024 * 1024) };

		await request(app.getHttpServer()).post('/api/qualquer').send(oversized).expect(413);
	});
});
