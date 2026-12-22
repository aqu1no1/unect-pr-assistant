import { DelayedError } from 'bullmq';
import { GithubError, GithubErrorKind } from '@/github/github.error.js';
import { ResourceLockedError } from './resource-lock.js';
import { LOCKED_RETRY_DELAY_MS, RescheduleJobError, runJob } from './run-job.js';
import { fakeJob } from './testing/fake-job.js';

const NOW = 1_800_000_000_000;

function rateLimited(retryAfterSeconds: number | null): GithubError {
	return new GithubError({ kind: GithubErrorKind.RATE_LIMITED, route: 'GET /x', status: 403, retryAfterSeconds });
}

describe('runJob', () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('executa a ação e conclui', async () => {
		const job = fakeJob('PROCESS', {});
		const action = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);

		await runJob(job, 'token', action);

		expect(action).toHaveBeenCalledOnce();
		expect(job.moveToDelayed).not.toHaveBeenCalled();
	});

	it('relança o erro comum para o BullMQ agendar a próxima tentativa', async () => {
		const job = fakeJob('PROCESS', {});
		const error = new Error('falhou');

		await expect(runJob(job, 'token', () => Promise.reject(error))).rejects.toBe(error);
		expect(job.moveToDelayed).not.toHaveBeenCalled();
	});

	it('adia o job sem gastar tentativa quando o recurso está travado', async () => {
		const job = fakeJob('PROCESS', {});

		await expect(
			runJob(job, 'token', () => Promise.reject(new ResourceLockedError('lock:pr-1'))),
		).rejects.toBeInstanceOf(DelayedError);
		expect(job.moveToDelayed).toHaveBeenCalledWith(NOW + LOCKED_RETRY_DELAY_MS, 'token');
	});

	it('adia o job pelo tempo pedido pelo GitHub no rate limit', async () => {
		const job = fakeJob('PROCESS', {});

		await expect(runJob(job, 'token', () => Promise.reject(rateLimited(120)))).rejects.toBeInstanceOf(DelayedError);
		expect(job.moveToDelayed).toHaveBeenCalledWith(NOW + 120_000, 'token');
	});

	it('adia o job pelo tempo pedido por quem executa', async () => {
		const job = fakeJob('PROCESS', {});

		await expect(
			runJob(job, 'token', () => Promise.reject(new RescheduleJobError(45_000, 'fora do horário'))),
		).rejects.toBeInstanceOf(DelayedError);
		expect(job.moveToDelayed).toHaveBeenCalledWith(NOW + 45_000, 'token');
	});

	it('trata rate limit sem tempo de espera como falha comum', async () => {
		const job = fakeJob('PROCESS', {});
		const error = rateLimited(null);

		await expect(runJob(job, 'token', () => Promise.reject(error))).rejects.toBe(error);
		expect(job.moveToDelayed).not.toHaveBeenCalled();
	});

	it('relança o erro de recurso travado quando não há token do worker', async () => {
		const job = fakeJob('PROCESS', {});

		await expect(
			runJob(job, undefined, () => Promise.reject(new ResourceLockedError('lock:pr-1'))),
		).rejects.toBeInstanceOf(ResourceLockedError);
	});
});
