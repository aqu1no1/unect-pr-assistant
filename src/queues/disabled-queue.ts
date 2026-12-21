import type { Queue } from './queue.enum.js';

export class QueuesDisabledError extends Error {
	constructor(readonly queue: Queue) {
		super(`Filas desligadas (QUEUES_ENABLED=false): nada foi enfileirado em ${queue}`);
		this.name = 'QueuesDisabledError';
	}
}

export class DisabledQueue {
	constructor(readonly name: Queue) {}

	add(): Promise<never> {
		return Promise.reject(new QueuesDisabledError(this.name));
	}

	addBulk(): Promise<never> {
		return Promise.reject(new QueuesDisabledError(this.name));
	}
}
