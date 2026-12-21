import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { isLastAttempt, jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import { GithubEventJob, type GithubEventJobData } from './enums/github-event-job.enum.js';
import { GITHUB_EVENT_HANDLER, type GithubEventHandler } from './github-event-handler.port.js';

export const GITHUB_EVENTS_CONCURRENCY = 5;

@Processor(Queue.GITHUB_EVENTS, { concurrency: GITHUB_EVENTS_CONCURRENCY })
export class GithubEventsProcessor extends WorkerHost {
	private readonly logger = new Logger(GithubEventsProcessor.name);

	constructor(@Inject(GITHUB_EVENT_HANDLER) private readonly handler: GithubEventHandler) {
		super();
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
