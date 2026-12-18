import { UnrecoverableError, type Job } from 'bullmq';

export interface JobContext {
	correlationId: string;
	isLastAttempt: boolean;
}

export type QueueJob<Data> = Pick<
	Job<Data>,
	'id' | 'name' | 'data' | 'opts' | 'attemptsMade' | 'queueName' | 'moveToDelayed'
>;

export function isLastAttempt(job: Pick<Job, 'attemptsMade' | 'opts'>): boolean {
	return job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
}

export function jobName<Name extends string>(names: readonly Name[], job: Pick<Job, 'name' | 'queueName'>): Name {
	const name = names.find((candidate) => candidate === job.name);
	if (name === undefined) {
		throw new UnrecoverableError(`Job desconhecido em ${job.queueName}: ${job.name}`);
	}
	return name;
}
