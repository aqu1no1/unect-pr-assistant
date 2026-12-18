import { Module } from '@nestjs/common';
import { registerWorker, type WorkerRegistration } from '@/queues/worker-module.js';
import { PR_SYNC_HANDLER, type PrSyncHandler } from './pr-sync-handler.port.js';
import { PrSyncProcessor } from './pr-sync.processor.js';

@Module({})
export class PrSyncWorkerModule {
	static register(registration: WorkerRegistration<PrSyncHandler>) {
		return registerWorker(
			{ module: PrSyncWorkerModule, processor: PrSyncProcessor, handlerToken: PR_SYNC_HANDLER },
			registration,
		);
	}
}
