import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '@/app.module.js';
import { configureApp } from '@/app.setup.js';

const METRICS_TOKEN = 'token-de-metricas-usado-so-nos-testes-e2e';

describe('Observabilidade (e2e)', () => {
	let app: NestExpressApplication;

	beforeAll(async () => {
		process.env.METRICS_TOKEN = METRICS_TOKEN;
		const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
		app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
		configureApp(app);
		await app.init();
	});

	afterAll(async () => {
		delete process.env.METRICS_TOKEN;
		await app.close();
	});

	it('GET /health/live responde sem consultar dependências', async () => {
		const response = await request(app.getHttpServer()).get('/health/live').expect(200);

		expect(response.body).toEqual({ status: 'ok', details: {} });
	});

	it('GET /health/ready confere o PostgreSQL', async () => {
		const response = await request(app.getHttpServer()).get('/health/ready').expect(200);

		expect(response.body).toEqual({ status: 'ok', details: { database: { status: 'up' } } });
	});

	it('recusa as métricas sem o token', async () => {
		await request(app.getHttpServer()).get('/metrics').expect(401);
		await request(app.getHttpServer()).get('/metrics').set('authorization', 'Bearer errado').expect(401);
	});

	it('entrega as métricas com o token, sem dado pessoal', async () => {
		const response = await request(app.getHttpServer())
			.get('/metrics')
			.set('authorization', `Bearer ${METRICS_TOKEN}`)
			.expect(200);

		expect(response.headers['content-type']).toContain('text/plain');
		expect(response.text).toContain('unect_github_request_failures_total');
		expect(response.text).toContain('unect_notifications_recent');
		expect(response.text).toContain('unect_repository_last_sync_age_seconds');
		expect(response.text).not.toMatch(/telegram|github_login|BOT_BACKEND/i);
	});

	it('mantém as métricas fora do prefixo da API', async () => {
		await request(app.getHttpServer()).get('/api/metrics').expect(404);
	});
});
