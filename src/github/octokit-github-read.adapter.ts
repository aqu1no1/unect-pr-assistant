import type { Octokit, RestEndpointMethodTypes } from '@octokit/rest';
import { GithubError, GithubErrorKind } from './github.error.js';
import type {
	GithubBranchRules,
	GithubCommitChecks,
	GithubCommitStatus,
	GithubPullRequest,
	GithubPullRequestSummary,
	GithubRateLimit,
	GithubReadPort,
	GithubRepositoryRef,
	GithubRequestedReviewers,
	GithubReview,
	GithubReviewState,
	GithubUserRef,
} from './github-read.port.js';
import type { ResponseHeaders } from './request-policy.js';

const PAGE_SIZE = 100;
const REVIEW_STATES: readonly GithubReviewState[] = [
	'APPROVED',
	'CHANGES_REQUESTED',
	'COMMENTED',
	'DISMISSED',
	'PENDING',
];
const STATUS_STATES: readonly GithubCommitStatus['state'][] = ['error', 'failure', 'pending', 'success'];

function isReviewState(state: string): state is GithubReviewState {
	return (REVIEW_STATES as readonly string[]).includes(state);
}

function isStatusState(state: string): state is GithubCommitStatus['state'] {
	return (STATUS_STATES as readonly string[]).includes(state);
}

type PullRequestListItem = RestEndpointMethodTypes['pulls']['list']['response']['data'][number];
type PullRequestData = RestEndpointMethodTypes['pulls']['get']['response']['data'];
type BranchRule = RestEndpointMethodTypes['repos']['getBranchRules']['response']['data'][number];

interface GithubAccount {
	id: number;
	login: string;
}

export interface GithubReadOptions {
	readBranchRules: boolean;
}

function date(value: string): Date;
function date(value: string | null | undefined): Date | null;
function date(value: string | null | undefined): Date | null {
	return value === null || value === undefined ? null : new Date(value);
}

function user(account: GithubAccount): GithubUserRef {
	return { id: String(account.id), login: account.login };
}

function toSummary(pull: PullRequestListItem | PullRequestData): GithubPullRequestSummary {
	return {
		number: pull.number,
		title: pull.title,
		state: pull.state === 'closed' ? 'closed' : 'open',
		draft: pull.draft ?? false,
		merged: pull.merged_at !== null,
		author: pull.user === null ? { id: '0', login: 'ghost' } : user(pull.user),
		headSha: pull.head.sha,
		baseRef: pull.base.ref,
		createdAt: date(pull.created_at),
		updatedAt: date(pull.updated_at),
		closedAt: date(pull.closed_at),
		mergedAt: date(pull.merged_at),
	};
}

function toReviewState(state: string): GithubReviewState {
	if (!isReviewState(state)) {
		throw new GithubError({
			kind: GithubErrorKind.UNEXPECTED,
			route: 'review.state',
			status: null,
			retryAfterSeconds: null,
		});
	}
	return state;
}

function toStatusState(state: string): GithubCommitStatus['state'] {
	return isStatusState(state) ? state : 'pending';
}

function toBranchRules(rules: BranchRule[]): GithubBranchRules {
	const result: GithubBranchRules = { requiredApprovingReviewCount: 0, requiredStatusChecks: [], mergeQueue: false };
	for (const rule of rules) {
		if (rule.type === 'pull_request' && rule.parameters !== undefined) {
			result.requiredApprovingReviewCount = Math.max(
				result.requiredApprovingReviewCount,
				rule.parameters.required_approving_review_count,
			);
		}
		if (rule.type === 'required_status_checks' && rule.parameters !== undefined) {
			for (const check of rule.parameters.required_status_checks) {
				if (!result.requiredStatusChecks.includes(check.context)) {
					result.requiredStatusChecks.push(check.context);
				}
			}
		}
		if (rule.type === 'merge_queue') {
			result.mergeQueue = true;
		}
	}
	return result;
}

export class RateLimitTracker {
	private latest: GithubRateLimit | null = null;

	update(headers: ResponseHeaders): void {
		const limit = Number(headers['x-ratelimit-limit']);
		const remaining = Number(headers['x-ratelimit-remaining']);
		const reset = Number(headers['x-ratelimit-reset']);
		if (
			[limit, remaining, reset].every((value) => Number.isFinite(value)) &&
			headers['x-ratelimit-limit'] !== undefined
		) {
			this.latest = { limit, remaining, resetAt: new Date(reset * 1000) };
		}
	}

	current(): GithubRateLimit | null {
		return this.latest;
	}
}

export class OctokitGithubReadAdapter implements GithubReadPort {
	constructor(
		private readonly octokit: Octokit,
		private readonly options: GithubReadOptions,
		private readonly rateLimit: RateLimitTracker,
	) {}

	async listOpenPullRequests({ owner, name }: GithubRepositoryRef): Promise<GithubPullRequestSummary[]> {
		const pulls = await this.octokit.paginate(this.octokit.rest.pulls.list, {
			owner,
			repo: name,
			state: 'open',
			per_page: PAGE_SIZE,
		});
		return pulls.map(toSummary);
	}

	async getPullRequest({ owner, name }: GithubRepositoryRef, number: number): Promise<GithubPullRequest> {
		const { data } = await this.octokit.rest.pulls.get({ owner, repo: name, pull_number: number });
		return {
			...toSummary(data),
			merged: data.merged,
			mergeable: data.mergeable,
			mergeableState: data.mergeable_state,
		};
	}

	async listReviews({ owner, name }: GithubRepositoryRef, number: number): Promise<GithubReview[]> {
		const reviews = await this.octokit.paginate(this.octokit.rest.pulls.listReviews, {
			owner,
			repo: name,
			pull_number: number,
			per_page: PAGE_SIZE,
		});
		return reviews.map((review) => ({
			id: String(review.id),
			reviewer: review.user === null ? null : user(review.user),
			state: toReviewState(review.state),
			commitId: review.commit_id,
			submittedAt: date(review.submitted_at),
		}));
	}

	async listRequestedReviewers(
		{ owner, name }: GithubRepositoryRef,
		number: number,
	): Promise<GithubRequestedReviewers> {
		const { data } = await this.octokit.rest.pulls.listRequestedReviewers({
			owner,
			repo: name,
			pull_number: number,
		});
		return {
			users: data.users.map(user),
			teams: data.teams.map((team) => ({ id: String(team.id), slug: team.slug })),
		};
	}

	async getCommitChecks({ owner, name }: GithubRepositoryRef, sha: string): Promise<GithubCommitChecks> {
		const checkRuns = await this.octokit.paginate(this.octokit.rest.checks.listForRef, {
			owner,
			repo: name,
			ref: sha,
			per_page: PAGE_SIZE,
		});

		const statuses: GithubCommitStatus[] = [];
		for (let page = 1; ; page++) {
			const { data } = await this.octokit.rest.repos.getCombinedStatusForRef({
				owner,
				repo: name,
				ref: sha,
				per_page: PAGE_SIZE,
				page,
			});
			statuses.push(
				...data.statuses.map((status) => ({ context: status.context, state: toStatusState(status.state) })),
			);
			if (data.statuses.length < PAGE_SIZE) {
				break;
			}
		}

		return {
			sha,
			checkRuns: checkRuns.map((run) => ({ name: run.name, status: run.status, conclusion: run.conclusion })),
			statuses,
		};
	}

	async getBranchRules({ owner, name }: GithubRepositoryRef, branch: string): Promise<GithubBranchRules | null> {
		if (!this.options.readBranchRules) {
			return null;
		}
		try {
			const rules = await this.octokit.paginate(this.octokit.rest.repos.getBranchRules, {
				owner,
				repo: name,
				branch,
				per_page: PAGE_SIZE,
			});
			return toBranchRules(rules);
		} catch (error) {
			if (
				error instanceof GithubError &&
				(error.kind === GithubErrorKind.FORBIDDEN || error.kind === GithubErrorKind.NOT_FOUND)
			) {
				return null;
			}
			throw error;
		}
	}

	lastRateLimit(): GithubRateLimit | null {
		return this.rateLimit.current();
	}
}
