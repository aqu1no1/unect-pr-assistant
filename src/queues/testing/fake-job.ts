import type { Mock } from 'vitest';
import type { QueueJob } from '@/queues/job-context.js';

export type FakeJob<Data> = QueueJob<Data> & {
	moveToDelayed: Mock<(timestamp: number, token?: string) => Promise<void>>;
};

export interface FakeJobOptions {
	queueName?: string;
	attemptsMade?: number;
	attempts?: number;
}

export function fakeJob<Data>(name: string, data: Data, options: FakeJobOptions = {}): FakeJob<Data> {
	return {
		id: `${name}-1`,
		name,
		data,
		queueName: options.queueName ?? 'fila-de-teste',
		attemptsMade: options.attemptsMade ?? 0,
		opts: { attempts: options.attempts ?? 5 },
		moveToDelayed: vi.fn<(timestamp: number, token?: string) => Promise<void>>().mockResolvedValue(undefined),
	};
}
