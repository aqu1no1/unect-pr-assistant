import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository as TypeOrmRepository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { GITHUB_READ_PORT, type GithubPullRequest, type GithubReadPort } from '@/github/github-read.port.js';
import { toRepositoryRef } from '@/github/repository-ref.js';
import { PendingActionsService } from '@/pending-actions/pending-actions.service.js';
import { pullRequestLockKey, ResourceLock } from '@/queues/resource-lock.js';
import type { Repository } from '@/repositories/entities/repository.entity.js';
import { PullRequest } from './entities/pull-request.entity.js';
import { PrSyncProducer } from './pr-sync.producer.js';
import { PullRequestFactsService, stateOf } from './pull-request-facts.service.js';

export const MAX_MERGEABLE_CHECKS = 3;

interface SavedId {
	id: string;
}

@Injectable()
export class PullRequestRefreshService {
	private readonly logger = new Logger(PullRequestRefreshService.name);

	constructor(
		@Inject(GITHUB_READ_PORT) private readonly github: GithubReadPort,
		@InjectRepository(PullRequest) private readonly pullRequests: TypeOrmRepository<PullRequest>,
		private readonly lock: ResourceLock,
		private readonly producer: PrSyncProducer,
		private readonly facts: PullRequestFactsService,
		private readonly pendingActions: PendingActionsService,
	) {}

	async refresh(repository: Pick<Repository, 'id' | 'fullName'>, number: number, mergeableChecks = 0): Promise<void> {
		const pull = await this.lock.runExclusive(pullRequestLockKey(repository.id, number), async () => {
			const current = await this.github.getPullRequest(toRepositoryRef(repository.fullName), number);
			const pullRequestId = await this.save(repository.id, current);
			if (pullRequestId !== null) {
				await this.pendingActions.recalculate(pullRequestId, await this.facts.collect(repository.id, current));
			}
			return current;
		});
		if (pull.state === 'open' && pull.mergeable === null && mergeableChecks < MAX_MERGEABLE_CHECKS) {
			await this.checkMergeableLater(repository.id, number, mergeableChecks + 1);
		}
	}

	private async checkMergeableLater(repositoryId: string, number: number, check: number): Promise<void> {
		try {
			await this.producer.enqueueMergeableCheck(repositoryId, number, check);
		} catch (error) {
			this.logger.warn(
				{ repositoryId, number, err: error },
				'Mergeable desconhecido até a próxima reconciliação',
			);
		}
	}

	private async save(repositoryId: string, pull: GithubPullRequest): Promise<string | null> {
		const snapshot = {
			title: pull.title,
			authorGithubUserId: pull.author.id,
			authorLogin: pull.author.login,
			state: stateOf(pull),
			draft: pull.draft,
			headSha: pull.headSha,
			mergeable: pull.mergeable,
			openedAt: pull.createdAt,
			closedAt: pull.closedAt,
			mergedAt: pull.mergedAt,
			githubUpdatedAt: pull.updatedAt,
			lastSyncedAt: new Date(),
		};
		const updated = await this.pullRequests
			.createQueryBuilder()
			.update()
			.set(snapshot)
			.where('repository_id = :repositoryId AND number = :number', { repositoryId, number: pull.number })
			.andWhere('(github_updated_at IS NULL OR github_updated_at <= :githubUpdatedAt)', {
				githubUpdatedAt: pull.updatedAt,
			})
			.returning(['id'])
			.execute();
		const updatedRows: SavedId[] = updated.raw;
		if (updatedRows.length > 0) {
			return updatedRows[0].id;
		}
		const inserted = await this.pullRequests
			.createQueryBuilder()
			.insert()
			.values({ id: uuidv7(), repositoryId, number: pull.number, ...snapshot })
			.orIgnore()
			.returning(['id'])
			.execute();
		const insertedRows: SavedId[] = inserted.raw;
		return insertedRows.length > 0 ? insertedRows[0].id : null;
	}
}
