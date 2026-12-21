import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository as TypeOrmRepository } from 'typeorm';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { PullRequestRefreshService } from '@/pull-requests/pull-request-refresh.service.js';
import type { JobContext } from '@/queues/job-context.js';
import { rescheduleDelayMs } from '@/queues/run-job.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { WebhookEvent } from './entities/webhook-event.entity.js';
import { WebhookEventStatus } from './enums/webhook-event-status.enum.js';
import type { GithubEventHandler } from './github-event-handler.port.js';

@Injectable()
export class GithubEventProcessingService implements GithubEventHandler {
	private readonly logger = new Logger(GithubEventProcessingService.name);

	constructor(
		@InjectRepository(WebhookEvent) private readonly webhookEvents: TypeOrmRepository<WebhookEvent>,
		@InjectRepository(Repository) private readonly repositories: TypeOrmRepository<Repository>,
		@InjectRepository(PullRequest) private readonly pullRequests: TypeOrmRepository<PullRequest>,
		private readonly refresher: PullRequestRefreshService,
	) {}

	async process(webhookEventId: string, { correlationId, isLastAttempt }: JobContext): Promise<void> {
		const event = await this.webhookEvents.findOneBy({ id: webhookEventId });
		if (event === null || event.status !== WebhookEventStatus.RECEIVED) {
			return;
		}
		const repository =
			event.repositoryId === null ? null : await this.repositories.findOneBy({ id: event.repositoryId });
		if (repository === null) {
			await this.finish(event, WebhookEventStatus.IGNORED);
			return;
		}
		try {
			const numbers = await this.affectedPullRequests(event, repository.id);
			for (const number of numbers) {
				await this.refresher.refresh(repository, number);
			}
			await this.finish(event, WebhookEventStatus.PROCESSED);
			this.logger.debug({ correlationId, webhookEventId, pullRequests: numbers.length }, 'Entrega processada');
		} catch (error) {
			if (isLastAttempt && rescheduleDelayMs(error) === null) {
				await this.finish(event, WebhookEventStatus.FAILED);
			}
			throw error;
		}
	}

	private async affectedPullRequests(event: WebhookEvent, repositoryId: string): Promise<number[]> {
		if (event.pullRequestNumber !== null) {
			return [event.pullRequestNumber];
		}
		if (event.headSha === null) {
			return [];
		}
		const pullRequests = await this.pullRequests.find({
			where: { repositoryId, headSha: event.headSha, state: PullRequestState.OPEN },
			select: { id: true, number: true },
			order: { number: 'ASC' },
		});
		return pullRequests.map((pullRequest) => pullRequest.number);
	}

	private async finish(event: WebhookEvent, status: WebhookEventStatus): Promise<void> {
		await this.webhookEvents.update(
			{ id: event.id, status: WebhookEventStatus.RECEIVED },
			{ status, processedAt: new Date() },
		);
	}
}
