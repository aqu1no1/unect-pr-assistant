import { Queue } from './queue.enum.js';

describe('Queue', () => {
	it('mantém os nomes das filas no Redis', () => {
		expect(Object.values(Queue)).toEqual(['github-events', 'pr-sync', 'notifications', 'maintenance']);
	});

	it('não usa : nos nomes, reservado pelo BullMQ nas chaves', () => {
		for (const name of Object.values(Queue)) {
			expect(name).not.toContain(':');
		}
	});
});
