import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { isLastAttempt, jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import { GithubEventJob, type GithubEventJobData } from './enums/github-event-job.enum.js';
import { GITHUB_EVENT_HANDLER, type GithubEventHandler } from './github-event-handler.port.js';

@Processor(Queue.GITHUB_EVENTS)
export class GithubEventsProcessor extends WorkerHost implements OnApplicationBootstrap {
	private readonly logger = new Logger(GithubEventsProcessor.name);

	constructor(
		@Inject(GITHUB_EVENT_HANDLER) private readonly handler: GithubEventHandler,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {
		super();
	}

	onApplicationBootstrap(): void {
		this.worker.concurrency = this.config.get('GITHUB_EVENTS_CONCURRENCY', { infer: true });
	}

	async process(job: QueueJob<GithubEventJobData>, token?: string): Promise<void> {
		await runJob(job, token, async () => {
			switch (jobName(Object.values(GithubEventJob), job)) {
				case GithubEventJob.PROCESS:
					await this.handler.process(job.data.webhookEventId, {
						correlationId: job.data.correlationId,
						isLastAttempt: isLastAttempt(job),
					});
					return;
			}
		});
	}

	@OnWorkerEvent('failed')
	onFailed(job: Job | undefined, error: Error): void {
		logFailedJob(this.logger, job, error);
	}
}
