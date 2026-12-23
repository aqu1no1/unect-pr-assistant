import { Module } from '@nestjs/common';
import { registerWorker, type WorkerRegistration } from '@/queues/worker-module.js';
import { RETENTION_HANDLER, type RetentionHandler } from './retention-handler.port.js';
import { RetentionProcessor } from './retention.processor.js';

@Module({})
export class RetentionWorkerModule {
	static register(registration: WorkerRegistration<RetentionHandler>) {
		return registerWorker(
			{ module: RetentionWorkerModule, processor: RetentionProcessor, handlerToken: RETENTION_HANDLER },
			registration,
		);
	}
}
