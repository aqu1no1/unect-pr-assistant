import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { HealthIndicatorService, TerminusModule } from '@nestjs/terminus';
import { DependencyHealth } from './dependency-health.js';
import { HealthController } from './health.controller.js';

async function setup(failing: boolean) {
	const moduleRef = await Test.createTestingModule({
		imports: [TerminusModule],
		controllers: [HealthController],
		providers: [
			{
				provide: DependencyHealth,
				inject: [HealthIndicatorService],
				useFactory: (indicators: HealthIndicatorService) => ({
					checks: () => [
						() => indicators.check('database').up(),
						() =>
							failing
								? indicators.check('redis').down({ message: 'connect ECONNREFUSED 10.0.0.5:6379' })
								: indicators.check('redis').up(),
					],
				}),
			},
		],
	}).compile();
	moduleRef.useLogger(false);
	return moduleRef.get(HealthController);
}

describe('HealthController', () => {
	it('liveness não depende de PostgreSQL nem Redis', async () => {
		const controller = await setup(true);

		await expect(controller.live()).resolves.toEqual({ status: 'ok', details: {} });
	});

	it('readiness lista o status de cada dependência', async () => {
		const controller = await setup(false);

		await expect(controller.ready()).resolves.toEqual({
			status: 'ok',
			details: { database: { status: 'up' }, redis: { status: 'up' } },
		});
	});

	it('readiness falha com 503 sem expor a mensagem interna', async () => {
		const controller = await setup(true);

		const error: unknown = await controller.ready().catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ServiceUnavailableException);
		const response = error instanceof ServiceUnavailableException ? error.getResponse() : null;
		expect(response).toEqual({
			status: 'error',
			details: { database: { status: 'up' }, redis: { status: 'down' } },
		});
		expect(JSON.stringify(response)).not.toContain('ECONNREFUSED');
	});
});
