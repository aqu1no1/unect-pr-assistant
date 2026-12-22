import type { JobContext } from '@/queues/job-context.js';
import type { RefreshMergeableJobData } from './enums/pr-sync-job.enum.js';

export const PR_SYNC_HANDLER = Symbol('PR_SYNC_HANDLER');

export interface PrSyncHandler {
	reconcileAll(context: JobContext): Promise<void>;
	reconcileRepository(repositoryId: string, context: JobContext): Promise<void>;
	refreshMergeable(target: Omit<RefreshMergeableJobData, 'correlationId'>, context: JobContext): Promise<void>;
}
