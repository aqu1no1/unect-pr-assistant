import { UnrecoverableError } from 'bullmq';
import { fakeJob } from '@/queues/testing/fake-job.js';
import { PrSyncJob } from './enums/pr-sync-job.enum.js';
import type { PrSyncHandler } from './pr-sync-handler.port.js';
import { PrSyncProcessor } from './pr-sync.processor.js';

function setup() {
	const handler = {
		reconcileAll: vi.fn<PrSyncHandler['reconcileAll']>().mockResolvedValue(undefined),
		reconcileRepository: vi.fn<PrSyncHandler['reconcileRepository']>().mockResolvedValue(undefined),
		refreshMergeable: vi.fn<PrSyncHandler['refreshMergeable']>().mockResolvedValue(undefined),
	};
	const processor = new PrSyncProcessor(handler);
	return { handler, processor };
}

describe('PrSyncProcessor', () => {
	it('distribui a reconciliação geral', async () => {
		const { handler, processor } = setup();

		await processor.process(fakeJob(PrSyncJob.RECONCILE_ALL, { correlationId: 'agendada' }), 'token');

		expect(handler.reconcileAll).toHaveBeenCalledWith({ correlationId: 'agendada', isLastAttempt: false });
		expect(handler.reconcileRepository).not.toHaveBeenCalled();
	});

	it('reconcilia o repositório do job', async () => {
		const { handler, processor } = setup();

		await processor.process(
			fakeJob(
				PrSyncJob.RECONCILE_REPOSITORY,
				{ repositoryId: 'repo-1', correlationId: 'c-1' },
				{ attemptsMade: 4 },
			),
			'token',
		);

		expect(handler.reconcileRepository).toHaveBeenCalledWith('repo-1', {
			correlationId: 'c-1',
			isLastAttempt: true,
		});
	});

	it('reconsulta o mergeable do PR do job', async () => {
		const { handler, processor } = setup();
		const target = { repositoryId: 'repo-1', number: 7, check: 2 };

		await processor.process(fakeJob(PrSyncJob.REFRESH_MERGEABLE, { ...target, correlationId: 'c-1' }), 'token');

		expect(handler.refreshMergeable).toHaveBeenCalledWith(target, { correlationId: 'c-1', isLastAttempt: false });
	});

	it('recusa reconsultar o mergeable sem o número do PR', async () => {
		const { handler, processor } = setup();

		await expect(
			processor.process(
				fakeJob(PrSyncJob.REFRESH_MERGEABLE, { repositoryId: 'repo-1', correlationId: 'c-1' }),
				'token',
			),
		).rejects.toBeInstanceOf(UnrecoverableError);
		expect(handler.refreshMergeable).not.toHaveBeenCalled();
	});

	it('recusa reconciliar repositório sem repositoryId', async () => {
		const { handler, processor } = setup();

		await expect(
			processor.process(fakeJob(PrSyncJob.RECONCILE_REPOSITORY, { correlationId: 'c-1' }), 'token'),
		).rejects.toBeInstanceOf(UnrecoverableError);
		expect(handler.reconcileRepository).not.toHaveBeenCalled();
	});
});
