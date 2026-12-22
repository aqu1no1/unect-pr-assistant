import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import { isLastAttempt, jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import {
	isReconcileRepositoryJobData,
	isRefreshMergeableJobData,
	PrSyncJob,
	type PrSyncJobData,
} from './enums/pr-sync-job.enum.js';
import { PR_SYNC_HANDLER, type PrSyncHandler } from './pr-sync-handler.port.js';

export const PR_SYNC_CONCURRENCY = 2;

@Processor(Queue.PR_SYNC, { concurrency: PR_SYNC_CONCURRENCY })
export class PrSyncProcessor extends WorkerHost {
	private readonly logger = new Logger(PrSyncProcessor.name);

	constructor(@Inject(PR_SYNC_HANDLER) private readonly handler: PrSyncHandler) {
		super();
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
				case PrSyncJob.REFRESH_MERGEABLE:
					if (!isRefreshMergeableJobData(job.data)) {
						throw new UnrecoverableError(
							`Job ${PrSyncJob.REFRESH_MERGEABLE} sem repositoryId, number ou check`,
						);
					}
					await this.handler.refreshMergeable(
						{ repositoryId: job.data.repositoryId, number: job.data.number, check: job.data.check },
						context,
					);
					return;
			}
		});
	}

	@OnWorkerEvent('failed')
	onFailed(job: Job | undefined, error: Error): void {
		logFailedJob(this.logger, job, error);
	}
}
