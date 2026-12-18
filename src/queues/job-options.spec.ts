import { COMPLETED_JOB_RETENTION_SECONDS, defaultJobOptions, RETRY_JITTER } from './job-options.js';

describe('defaultJobOptions', () => {
	it('limita as tentativas e usa backoff exponencial com jitter', () => {
		expect(defaultJobOptions({ attempts: 5, backoffDelayMs: 2_000 })).toMatchObject({
			attempts: 5,
			backoff: { type: 'exponential', delay: 2_000, jitter: RETRY_JITTER },
		});
	});

	it('guarda o concluído por um dia e mantém a falha visível', () => {
		expect(defaultJobOptions({ attempts: 5, backoffDelayMs: 2_000 })).toMatchObject({
			removeOnComplete: { age: COMPLETED_JOB_RETENTION_SECONDS },
			removeOnFail: false,
		});
	});
});
