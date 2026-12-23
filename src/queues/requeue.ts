import type { Queue as BullQueue, JobsOptions } from 'bullmq';

export async function requeue(
	queue: BullQueue,
	name: string,
	data: unknown,
	options: JobsOptions & { jobId: string },
): Promise<void> {
	const existing = await queue.getJob(options.jobId);
	if (existing !== undefined && (await existing.isFailed())) {
		await existing.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
		return;
	}
	await queue.add(name, data, options);
}
