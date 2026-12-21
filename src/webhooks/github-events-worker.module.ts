import { Module } from '@nestjs/common';
import { registerWorker, type WorkerRegistration } from '@/queues/worker-module.js';
import { GITHUB_EVENT_HANDLER, type GithubEventHandler } from './github-event-handler.port.js';
import { GithubEventsProcessor } from './github-events.processor.js';

@Module({})
export class GithubEventsWorkerModule {
	static register(registration: WorkerRegistration<GithubEventHandler>) {
		return registerWorker(
			{ module: GithubEventsWorkerModule, processor: GithubEventsProcessor, handlerToken: GITHUB_EVENT_HANDLER },
			registration,
		);
	}
}
