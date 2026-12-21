import { ConfigService } from '@nestjs/config';
import { UnrecoverableError } from 'bullmq';
import { fakeJob } from '@/queues/testing/fake-job.js';
import { GithubEventJob, type GithubEventJobData } from './enums/github-event-job.enum.js';
import type { GithubEventHandler } from './github-event-handler.port.js';
import { GithubEventsProcessor } from './github-events.processor.js';

const data: GithubEventJobData = { webhookEventId: 'evento-1', correlationId: 'entrega-1' };

function setup() {
	const handler = { process: vi.fn<GithubEventHandler['process']>().mockResolvedValue(undefined) };
	const processor = new GithubEventsProcessor(handler, new ConfigService({}));
	return { handler, processor };
}

describe('GithubEventsProcessor', () => {
	it('entrega o evento ao handler com o correlation id', async () => {
		const { handler, processor } = setup();

		await processor.process(fakeJob(GithubEventJob.PROCESS, data, { attemptsMade: 0, attempts: 5 }), 'token');

		expect(handler.process).toHaveBeenCalledWith('evento-1', { correlationId: 'entrega-1', isLastAttempt: false });
	});

	it('avisa o handler quando é a última tentativa', async () => {
		const { handler, processor } = setup();

		await processor.process(fakeJob(GithubEventJob.PROCESS, data, { attemptsMade: 4, attempts: 5 }), 'token');

		expect(handler.process).toHaveBeenCalledWith('evento-1', { correlationId: 'entrega-1', isLastAttempt: true });
	});

	it('relança o erro do handler para o BullMQ tentar de novo', async () => {
		const { handler, processor } = setup();
		handler.process.mockRejectedValue(new Error('banco fora'));

		await expect(processor.process(fakeJob(GithubEventJob.PROCESS, data), 'token')).rejects.toThrow('banco fora');
	});

	it('recusa um tipo de job desconhecido sem nova tentativa', async () => {
		const { handler, processor } = setup();

		await expect(processor.process(fakeJob('OUTRO', data), 'token')).rejects.toBeInstanceOf(UnrecoverableError);
		expect(handler.process).not.toHaveBeenCalled();
	});
});
