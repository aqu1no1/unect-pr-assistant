import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue as BullQueue } from 'bullmq';
import { Queue } from '@/queues/queue.enum.js';
import { DISCARD_WHEN_DONE } from '@/queues/job-options.js';
import { RetentionJob, type RetentionJobData } from './enums/retention-job.enum.js';

export const RETENTION_SCHEDULER_ID = 'retention-purge';

export const RETENTION_PATTERN = '0 3 * * *';

@Injectable()
export class RetentionProducer {
	constructor(@InjectQueue(Queue.MAINTENANCE) private readonly queue: BullQueue) {}

	async scheduleDaily(timeZone: string): Promise<void> {
		await this.queue.upsertJobScheduler(
			RETENTION_SCHEDULER_ID,
			{ pattern: RETENTION_PATTERN, tz: timeZone },
			{
				name: RetentionJob.PURGE,
				data: { correlationId: RETENTION_SCHEDULER_ID } satisfies RetentionJobData,
				opts: DISCARD_WHEN_DONE,
			},
		);
	}
}
