import { DisabledQueue, QueuesDisabledError } from './disabled-queue.js';
import { Queue } from './queue.enum.js';
import { queuesEnabled } from './queues-enabled.js';

describe('DisabledQueue', () => {
	it('recusa enfileirar e diz qual fila está desligada', async () => {
		const queue = new DisabledQueue(Queue.GITHUB_EVENTS);

		await expect(queue.add()).rejects.toBeInstanceOf(QueuesDisabledError);
		await expect(queue.addBulk()).rejects.toThrow(Queue.GITHUB_EVENTS);
	});
});

describe('queuesEnabled', () => {
	it.each([
		[undefined, true],
		['true', true],
		['false', false],
		['FALSE', false],
	])('QUEUES_ENABLED=%s liga as filas: %s', (value, expected) => {
		expect(queuesEnabled({ QUEUES_ENABLED: value })).toBe(expected);
	});
});
