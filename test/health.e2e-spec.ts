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

	it('manda os headers de segurança e nada de x-powered-by', async () => {
		const response = await request(app.getHttpServer()).get('/health').expect(200);

		expect(response.headers['content-security-policy']).toContain("default-src 'none'");
		expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
		expect(response.headers['x-content-type-options']).toBe('nosniff');
		expect(response.headers['referrer-policy']).toBe('no-referrer');
		expect(response.headers['strict-transport-security']).toBeDefined();
		expect(response.headers['x-powered-by']).toBeUndefined();
	});

	it('não libera CORS para outra origem', async () => {
		const response = await request(app.getHttpServer())
			.options('/api/projects')
			.set({ origin: 'https://atacante.example', 'access-control-request-method': 'GET' });

		expect(response.headers['access-control-allow-origin']).toBeUndefined();
	});

	it('recusa corpo JSON acima do limite', async () => {
		await request(app.getHttpServer())
			.post('/api/telegram-links')
			.set('content-type', 'application/json')
			.send(JSON.stringify({ telegramUserId: '1', filler: 'x'.repeat(1_100_000) }))
			.expect(413);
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
