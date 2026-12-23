import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import { RETENTION_HANDLER, type RetentionHandler } from './retention-handler.port.js';
import { RetentionJob, type RetentionJobData } from './enums/retention-job.enum.js';

export const RETENTION_CONCURRENCY = 1;

@Processor(Queue.MAINTENANCE, { concurrency: RETENTION_CONCURRENCY })
export class RetentionProcessor extends WorkerHost {
	private readonly logger = new Logger(RetentionProcessor.name);

	constructor(@Inject(RETENTION_HANDLER) private readonly handler: RetentionHandler) {
		super();
	}

	async process(job: QueueJob<RetentionJobData>, token?: string): Promise<void> {
		await runJob(job, token, async () => {
			switch (jobName(Object.values(RetentionJob), job)) {
				case RetentionJob.PURGE:
					await this.handler.purge();
					return;
			}
		});
	}

	@OnWorkerEvent('failed')
	onFailed(job: Job | undefined, error: Error): void {
		logFailedJob(this.logger, job, error);
	}
}
