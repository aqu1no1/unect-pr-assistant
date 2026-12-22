import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue as BullQueue } from 'bullmq';
import { Queue } from '@/queues/queue.enum.js';
import {
	PrSyncJob,
	type ReconcileAllJobData,
	type ReconcileRepositoryJobData,
	type RefreshMergeableJobData,
} from './enums/pr-sync-job.enum.js';

export const RECONCILE_SCHEDULER_ID = 'reconcile-repositories';

export const MERGEABLE_CHECK_DELAY_MS = 15_000;

const DISCARD_WHEN_DONE = { removeOnComplete: true, removeOnFail: true };

export function reconcileRepositoryJobId(repositoryId: string): string {
	return `pr-sync-${repositoryId}`;
}

@Injectable()
export class PrSyncProducer {
	constructor(@InjectQueue(Queue.PR_SYNC) private readonly queue: BullQueue) {}

	async enqueueRepository(repositoryId: string, correlationId: string): Promise<void> {
		await this.queue.add(
			PrSyncJob.RECONCILE_REPOSITORY,
			{ repositoryId, correlationId } satisfies ReconcileRepositoryJobData,
			{ jobId: reconcileRepositoryJobId(repositoryId), ...DISCARD_WHEN_DONE },
		);
	}

	async scheduleReconciliation(everyMs: number): Promise<void> {
		await this.queue.upsertJobScheduler(
			RECONCILE_SCHEDULER_ID,
			{ every: everyMs },
			{
				name: PrSyncJob.RECONCILE_ALL,
				data: { correlationId: RECONCILE_SCHEDULER_ID } satisfies ReconcileAllJobData,
				opts: DISCARD_WHEN_DONE,
			},
		);
	}

	async enqueueMergeableCheck(repositoryId: string, number: number, check: number): Promise<void> {
		const jobId = `pr-mergeable-${repositoryId}-${number}-${check}`;
		await this.queue.add(
			PrSyncJob.REFRESH_MERGEABLE,
			{ repositoryId, number, check, correlationId: jobId } satisfies RefreshMergeableJobData,
			{ jobId, delay: MERGEABLE_CHECK_DELAY_MS * 2 ** (check - 1), ...DISCARD_WHEN_DONE },
		);
	}
}
