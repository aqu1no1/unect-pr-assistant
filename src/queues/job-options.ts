import type { DefaultJobOptions } from 'bullmq';

export const RETRY_JITTER = 0.5;

export const COMPLETED_JOB_RETENTION_SECONDS = 24 * 60 * 60;

export interface RetryPolicy {
	attempts: number;
	backoffDelayMs: number;
}

export function defaultJobOptions({ attempts, backoffDelayMs }: RetryPolicy): DefaultJobOptions {
	return {
		attempts,
		backoff: { type: 'exponential', delay: backoffDelayMs, jitter: RETRY_JITTER },
		removeOnComplete: { age: COMPLETED_JOB_RETENTION_SECONDS },
		removeOnFail: false,
	};
}
