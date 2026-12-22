import { DelayedError, type Job } from 'bullmq';
import { GithubError, GithubErrorKind } from '@/github/github.error.js';
import { runInLogContext } from '@/logger/log-context.js';
import { ResourceLockedError } from './resource-lock.js';

export const LOCKED_RETRY_DELAY_MS = 1_000;

export class RescheduleJobError extends Error {
	constructor(
		readonly delayMs: number,
		reason: string,
	) {
		super(reason);
		this.name = 'RescheduleJobError';
	}
}

export function rescheduleDelayMs(error: unknown): number | null {
	if (error instanceof RescheduleJobError) {
		return error.delayMs;
	}
	if (error instanceof ResourceLockedError) {
		return LOCKED_RETRY_DELAY_MS;
	}
	if (
		error instanceof GithubError &&
		error.kind === GithubErrorKind.RATE_LIMITED &&
		error.retryAfterSeconds !== null
	) {
		return error.retryAfterSeconds * 1_000;
	}
	return null;
}

export type RunnableJob = Pick<Job, 'moveToDelayed' | 'id' | 'name' | 'queueName' | 'data'>;

export function correlationIdOf(job: Pick<Job, 'data'>): string | undefined {
	const data: unknown = job.data;
	return typeof data === 'object' &&
		data !== null &&
		'correlationId' in data &&
		typeof data.correlationId === 'string'
		? data.correlationId
		: undefined;
}

export function runJob(job: RunnableJob, token: string | undefined, action: () => Promise<void>): Promise<void> {
	return runInLogContext(
		{ correlationId: correlationIdOf(job), queue: job.queueName, jobId: job.id, job: job.name },
		() => runJobAction(job, token, action),
	);
}

async function runJobAction(job: RunnableJob, token: string | undefined, action: () => Promise<void>): Promise<void> {
	try {
		await action();
	} catch (error) {
		const delayMs = rescheduleDelayMs(error);
		if (delayMs === null || token === undefined) {
			throw error;
		}
		await job.moveToDelayed(Date.now() + delayMs, token);
		throw new DelayedError();
	}
}
