import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository as TypeOrmRepository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import {
	GITHUB_READ_PORT,
	type GithubPullRequest,
	type GithubReadPort,
	type GithubRepositoryRef,
} from '@/github/github-read.port.js';
import { pullRequestLockKey, ResourceLock } from '@/queues/resource-lock.js';
import type { Repository } from '@/repositories/entities/repository.entity.js';
import { PullRequest } from './entities/pull-request.entity.js';
import { PullRequestState } from './enums/pull-request-state.enum.js';

function repositoryRef(fullName: string): GithubRepositoryRef {
	const [owner, name] = fullName.split('/');
	return { owner, name };
}

function stateOf(pull: GithubPullRequest): PullRequestState {
	if (pull.merged) {
		return PullRequestState.MERGED;
	}
	return pull.state === 'open' ? PullRequestState.OPEN : PullRequestState.CLOSED;
}

@Injectable()
export class PullRequestRefreshService {
	constructor(
		@Inject(GITHUB_READ_PORT) private readonly github: GithubReadPort,
		@InjectRepository(PullRequest) private readonly pullRequests: TypeOrmRepository<PullRequest>,
		private readonly lock: ResourceLock,
	) {}

	async refresh(repository: Pick<Repository, 'id' | 'fullName'>, number: number): Promise<void> {
		await this.lock.runExclusive(pullRequestLockKey(repository.id, number), async () => {
			const pull = await this.github.getPullRequest(repositoryRef(repository.fullName), number);
			await this.save(repository.id, pull);
		});
	}

	private async save(repositoryId: string, pull: GithubPullRequest): Promise<void> {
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
			.execute();
		if (updated.affected !== 0) {
			return;
		}
		await this.pullRequests
			.createQueryBuilder()
			.insert()
			.values({ id: uuidv7(), repositoryId, number: pull.number, ...snapshot })
			.orIgnore()
			.execute();
	}
}
