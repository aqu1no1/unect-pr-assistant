import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository as TypeOrmRepository } from 'typeorm';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { GITHUB_READ_PORT, type GithubReadPort } from '@/github/github-read.port.js';
import { GithubError, GithubErrorKind } from '@/github/github.error.js';
import { toRepositoryRef } from '@/github/repository-ref.js';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';
import type { JobContext } from '@/queues/job-context.js';
import { ResourceLockedError } from '@/queues/resource-lock.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { PullRequest } from './entities/pull-request.entity.js';
import type { RefreshMergeableJobData } from './enums/pr-sync-job.enum.js';
import { PullRequestState } from './enums/pull-request-state.enum.js';
import type { PrSyncHandler } from './pr-sync-handler.port.js';
import { PrSyncProducer } from './pr-sync.producer.js';
import { PullRequestRefreshService } from './pull-request-refresh.service.js';

export const RECONCILE_BATCH_SIZE = 5;

export class IncompleteReconciliationError extends Error {
	constructor(
		readonly repositoryId: string,
		readonly failures: number,
	) {
		super(`Reconciliação incompleta do repositório ${repositoryId}: ${failures} PR(s) com erro`);
		this.name = 'IncompleteReconciliationError';
	}
}

type SyncTarget = Pick<Repository, 'id' | 'fullName'>;

function isRateLimited(error: unknown): error is GithubError {
	return error instanceof GithubError && error.kind === GithubErrorKind.RATE_LIMITED;
}

@Injectable()
export class PullRequestReconciliationService implements PrSyncHandler {
	private readonly logger = new Logger(PullRequestReconciliationService.name);

	constructor(
		@Inject(GITHUB_READ_PORT) private readonly github: GithubReadPort,
		@InjectRepository(Repository) private readonly repositories: TypeOrmRepository<Repository>,
		@InjectRepository(PullRequest) private readonly pullRequests: TypeOrmRepository<PullRequest>,
		private readonly refresher: PullRequestRefreshService,
		private readonly producer: PrSyncProducer,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async reconcileAll({ correlationId }: JobContext): Promise<void> {
		const repositories = await this.repositories.find({
			where: { project: { status: ProjectStatus.ACTIVE } },
			select: { id: true },
			order: { id: 'ASC' },
		});
		for (const repository of repositories) {
			await this.producer.enqueueRepository(repository.id, correlationId);
		}
		this.logger.log({ correlationId, repositories: repositories.length }, 'Reconciliação distribuída');
	}

	async reconcileRepository(repositoryId: string, { correlationId }: JobContext): Promise<void> {
		const repository = await this.findActive(repositoryId);
		if (repository === null) {
			return;
		}
		const startedAt = Date.now();
		this.logger.debug({ correlationId, repositoryId }, 'Reconciliação iniciada');
		try {
			const pullRequests = await this.reconcile(repository);
			await this.repositories.update({ id: repositoryId }, { lastSyncedAt: new Date(), staleSince: null });
			this.logger.log(
				{ correlationId, repositoryId, pullRequests, durationMs: Date.now() - startedAt },
				'Reconciliação concluída',
			);
		} catch (error) {
			await this.markStale(repositoryId);
			throw error;
		}
	}

	async refreshMergeable({
		repositoryId,
		number,
		check,
	}: Omit<RefreshMergeableJobData, 'correlationId'>): Promise<void> {
		const repository = await this.findActive(repositoryId);
		if (repository !== null) {
			await this.refresher.refresh(repository, number, check);
		}
	}

	private findActive(id: string): Promise<SyncTarget | null> {
		return this.repositories.findOne({
			where: { id, project: { status: ProjectStatus.ACTIVE } },
			select: { id: true, fullName: true },
		});
	}

	private async reconcile(repository: SyncTarget): Promise<number> {
		this.assertRateLimitReserve();
		const open = await this.github.listOpenPullRequests(toRepositoryRef(repository.fullName));
		const known = await this.pullRequests.find({
			where: { repositoryId: repository.id, state: PullRequestState.OPEN },
			select: { id: true, number: true },
		});
		const numbers = [...new Set([...open, ...known].map((pull) => pull.number))];

		let failures = 0;
		for (let index = 0; index < numbers.length; index += RECONCILE_BATCH_SIZE) {
			this.assertRateLimitReserve();
			failures += await this.refreshBatch(repository, numbers.slice(index, index + RECONCILE_BATCH_SIZE));
		}
		if (failures > 0) {
			throw new IncompleteReconciliationError(repository.id, failures);
		}
		return numbers.length;
	}

	private async refreshBatch(repository: SyncTarget, numbers: number[]): Promise<number> {
		const results = await Promise.allSettled(numbers.map((number) => this.refresher.refresh(repository, number)));
		let failures = 0;
		for (const [index, result] of results.entries()) {
			if (result.status === 'fulfilled') {
				continue;
			}
			const reason: unknown = result.reason;
			if (reason instanceof ResourceLockedError) {
				continue;
			}
			if (isRateLimited(reason)) {
				throw reason;
			}
			failures += 1;
			this.logger.warn(
				{ repositoryId: repository.id, number: numbers[index], err: reason },
				'Falha ao reconciliar o PR',
			);
		}
		return failures;
	}

	private assertRateLimitReserve(): void {
		const quota = this.github.lastRateLimit();
		if (quota === null) {
			return;
		}
		const waitMs = quota.resetAt.getTime() - Date.now();
		const reserve = quota.limit * this.config.get('GITHUB_RATE_LIMIT_RESERVE_RATIO', { infer: true });
		if (waitMs > 0 && quota.remaining < reserve) {
			throw new GithubError({
				kind: GithubErrorKind.RATE_LIMITED,
				route: 'reserva da reconciliação',
				status: null,
				retryAfterSeconds: Math.ceil(waitMs / 1000),
			});
		}
	}

	private async markStale(id: string): Promise<void> {
		await this.repositories
			.createQueryBuilder()
			.update()
			.set({ staleSince: () => 'COALESCE("stale_since", now())' })
			.where('id = :id', { id })
			.execute();
	}
}
