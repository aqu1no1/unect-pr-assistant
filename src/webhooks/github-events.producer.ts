import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue as BullQueue } from 'bullmq';
import { Queue } from '@/queues/queue.enum.js';
import { requeue } from '@/queues/requeue.js';
import { GithubEventJob, type GithubEventJobData } from './enums/github-event-job.enum.js';

export interface GithubEventToEnqueue {
	webhookEventId: string;
	deliveryId: string;
}

export function githubEventJobId(deliveryId: string): string {
	return `github-event-${deliveryId}`;
}

@Injectable()
export class GithubEventsProducer {
	constructor(@InjectQueue(Queue.GITHUB_EVENTS) private readonly queue: BullQueue) {}

	async enqueue({ webhookEventId, deliveryId }: GithubEventToEnqueue): Promise<void> {
		await this.queue.add(
			GithubEventJob.PROCESS,
			{ webhookEventId, correlationId: deliveryId } satisfies GithubEventJobData,
			{ jobId: githubEventJobId(deliveryId) },
		);
	}

	async requeue({ webhookEventId, deliveryId }: GithubEventToEnqueue): Promise<void> {
		await requeue(
			this.queue,
			GithubEventJob.PROCESS,
			{ webhookEventId, correlationId: deliveryId } satisfies GithubEventJobData,
			{ jobId: githubEventJobId(deliveryId) },
		);
	}
}
