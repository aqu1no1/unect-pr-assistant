import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UnrecoverableError, type Job } from 'bullmq';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { isLastAttempt, jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import { isReconcileRepositoryJobData, PrSyncJob, type PrSyncJobData } from './enums/pr-sync-job.enum.js';
import { PR_SYNC_HANDLER, type PrSyncHandler } from './pr-sync-handler.port.js';

@Processor(Queue.PR_SYNC)
export class PrSyncProcessor extends WorkerHost implements OnApplicationBootstrap {
	private readonly logger = new Logger(PrSyncProcessor.name);

	constructor(
		@Inject(PR_SYNC_HANDLER) private readonly handler: PrSyncHandler,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {
		super();
	}

	onApplicationBootstrap(): void {
		this.worker.concurrency = this.config.get('PR_SYNC_CONCURRENCY', { infer: true });
	}

	async process(job: QueueJob<PrSyncJobData>, token?: string): Promise<void> {
		const context = { correlationId: job.data.correlationId, isLastAttempt: isLastAttempt(job) };
		await runJob(job, token, async () => {
			switch (jobName(Object.values(PrSyncJob), job)) {
				case PrSyncJob.RECONCILE_ALL:
					await this.handler.reconcileAll(context);
					return;
				case PrSyncJob.RECONCILE_REPOSITORY:
					if (!isReconcileRepositoryJobData(job.data)) {
						throw new UnrecoverableError(`Job ${PrSyncJob.RECONCILE_REPOSITORY} sem repositoryId`);
					}
					await this.handler.reconcileRepository(job.data.repositoryId, context);
					return;
			}
		});
	}

	@OnWorkerEvent('failed')
	onFailed(job: Job | undefined, error: Error): void {
		logFailedJob(this.logger, job, error);
	}
}
