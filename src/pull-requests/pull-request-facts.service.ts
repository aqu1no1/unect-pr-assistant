import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository as TypeOrmRepository } from 'typeorm';
import {
	GITHUB_READ_PORT,
	type GithubCheckRun,
	type GithubCommitStatus,
	type GithubPullRequest,
	type GithubReadPort,
	type GithubRepositoryRef,
	type GithubReview,
} from '@/github/github-read.port.js';
import { toRepositoryRef } from '@/github/repository-ref.js';
import {
	CheckOutcome,
	type CheckFact,
	type PullRequestFacts,
	type ReviewFact,
} from '@/pending-actions/rules/pull-request-facts.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { PullRequestState } from './enums/pull-request-state.enum.js';
import { ReviewState } from './enums/review-state.enum.js';

const SUCCESSFUL_CONCLUSIONS = new Set(['success', 'neutral', 'skipped']);
const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure']);

function checkRunOutcome(run: GithubCheckRun): CheckOutcome {
	if (run.status !== 'completed' || run.conclusion === null) {
		return CheckOutcome.PENDING;
	}
	if (SUCCESSFUL_CONCLUSIONS.has(run.conclusion)) {
		return CheckOutcome.SUCCESS;
	}
	return FAILED_CONCLUSIONS.has(run.conclusion) ? CheckOutcome.FAILURE : CheckOutcome.PENDING;
}

function statusOutcome(status: GithubCommitStatus): CheckOutcome {
	if (status.state === 'success') {
		return CheckOutcome.SUCCESS;
	}
	return status.state === 'pending' ? CheckOutcome.PENDING : CheckOutcome.FAILURE;
}

function toReviewFact(review: GithubReview): ReviewFact | null {
	if (review.reviewer === null || review.submittedAt === null || review.state === 'PENDING') {
		return null;
	}
	return {
		reviewerGithubId: review.reviewer.id,
		state: ReviewState[review.state],
		commitId: review.commitId,
		submittedAt: review.submittedAt,
	};
}

export function stateOf(pull: GithubPullRequest): PullRequestState {
	if (pull.merged) {
		return PullRequestState.MERGED;
	}
	return pull.state === 'open' ? PullRequestState.OPEN : PullRequestState.CLOSED;
}

@Injectable()
export class PullRequestFactsService {
	constructor(
		@Inject(GITHUB_READ_PORT) private readonly github: GithubReadPort,
		@InjectRepository(Repository) private readonly repositories: TypeOrmRepository<Repository>,
	) {}

	async collect(repositoryId: string, pull: GithubPullRequest): Promise<PullRequestFacts> {
		const base = {
			state: stateOf(pull),
			draft: pull.draft,
			authorGithubId: pull.author.id,
			headSha: pull.headSha,
			mergeable: pull.mergeable,
			mergeableState: pull.mergeableState,
		};
		if (base.state !== PullRequestState.OPEN) {
			return {
				...base,
				requestedUserIds: [],
				requestedTeamIds: [],
				reviews: [],
				checks: null,
				requiredChecks: [],
				branchRules: null,
				requiredApprovals: 1,
				mergeOwnerGithubId: null,
			};
		}
		const repository = await this.repositories.findOneOrFail({
			where: { id: repositoryId },
			relations: { project: { mergeOwner: true } },
		});
		const ref = toRepositoryRef(repository.fullName);
		const [reviews, requested, checks, branchRules] = await Promise.all([
			this.github.listReviews(ref, pull.number),
			this.github.listRequestedReviewers(ref, pull.number),
			this.checks(ref, pull.headSha),
			this.github.getBranchRules(ref, pull.baseRef),
		]);
		return {
			...base,
			requestedUserIds: requested.users.map((found) => found.id),
			requestedTeamIds: requested.teams.map((team) => team.id),
			reviews: reviews.map(toReviewFact).filter((review) => review !== null),
			checks,
			requiredChecks: repository.requiredChecks,
			branchRules,
			requiredApprovals: repository.project.requiredApprovals,
			mergeOwnerGithubId: repository.project.mergeOwner?.githubUserId ?? null,
		};
	}

	private async checks(ref: GithubRepositoryRef, sha: string): Promise<CheckFact[]> {
		const { checkRuns, statuses } = await this.github.getCommitChecks(ref, sha);
		return [
			...checkRuns.map((run) => ({ name: run.name, outcome: checkRunOutcome(run) })),
			...statuses.map((status) => ({ name: status.context, outcome: statusOutcome(status) })),
		];
	}
}
