import type { Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';

export function logFailedJob(
	logger: Logger,
	job: Pick<Job, 'queueName' | 'id' | 'name' | 'attemptsMade' | 'opts'> | undefined,
	error: Error,
): void {
	if (job === undefined) {
		logger.error({ err: error }, 'Job falhou');
		return;
	}
	const fields = { queue: job.queueName, jobId: job.id, name: job.name, attemptsMade: job.attemptsMade, err: error };
	const exhausted = error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
	if (exhausted) {
		logger.error(fields, 'Job falhou sem novas tentativas');
		return;
	}
	logger.warn(fields, 'Job falhou e será tentado de novo');
}
