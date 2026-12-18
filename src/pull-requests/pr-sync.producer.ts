import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue as BullQueue } from 'bullmq';
import { Queue } from '@/queues/queue.enum.js';
import { PrSyncJob, type ReconcileRepositoryJobData } from './enums/pr-sync-job.enum.js';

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
			{ jobId: reconcileRepositoryJobId(repositoryId), removeOnComplete: true, removeOnFail: true },
		);
	}
}
