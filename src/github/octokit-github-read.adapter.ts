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
type BranchProtection = RestEndpointMethodTypes['repos']['getBranchProtection']['response']['data'];

const CLASSIC_PROTECTION = 'classic_branch_protection';
const RULE_TYPES_WITHOUT_MERGE_EFFECT: ReadonlySet<string> = new Set([
	'creation',
	'deletion',
	'non_fast_forward',
	'required_linear_history',
]);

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

function emptyBranchRules(): GithubBranchRules {
	return {
		requiredApprovingReviewCount: 0,
		requiredStatusChecks: [],
		requireUpToDateBranch: false,
		requireCodeOwnerReview: false,
		requireLastPushApproval: false,
		requireConversationResolution: false,
		dismissStaleReviewsOnPush: false,
		mergeQueue: false,
		unverifiableRules: [],
	};
}

function addUnique(list: string[], value: string): void {
	if (!list.includes(value)) {
		list.push(value);
	}
}

function applyRulesets(result: GithubBranchRules, rules: BranchRule[]): void {
	for (const rule of rules) {
		if (rule.type === 'pull_request') {
			if (rule.parameters !== undefined) {
				result.requiredApprovingReviewCount = Math.max(
					result.requiredApprovingReviewCount,
					rule.parameters.required_approving_review_count,
				);
				result.requireCodeOwnerReview ||= rule.parameters.require_code_owner_review;
				result.requireLastPushApproval ||= rule.parameters.require_last_push_approval;
				result.requireConversationResolution ||= rule.parameters.required_review_thread_resolution;
				result.dismissStaleReviewsOnPush ||= rule.parameters.dismiss_stale_reviews_on_push;
			}
		} else if (rule.type === 'required_status_checks') {
			if (rule.parameters !== undefined) {
				result.requireUpToDateBranch ||= rule.parameters.strict_required_status_checks_policy;
				for (const check of rule.parameters.required_status_checks) {
					addUnique(result.requiredStatusChecks, check.context);
				}
			}
		} else if (rule.type === 'merge_queue') {
			result.mergeQueue = true;
		} else if (!RULE_TYPES_WITHOUT_MERGE_EFFECT.has(rule.type)) {
			addUnique(result.unverifiableRules, rule.type);
		}
	}
}

function applyClassicProtection(result: GithubBranchRules, protection: BranchProtection): void {
	const reviews = protection.required_pull_request_reviews;
	if (reviews !== undefined) {
		result.requiredApprovingReviewCount = Math.max(
			result.requiredApprovingReviewCount,
			reviews.required_approving_review_count ?? 0,
		);
		result.requireCodeOwnerReview ||= reviews.require_code_owner_reviews;
		result.requireLastPushApproval ||= reviews.require_last_push_approval ?? false;
		result.dismissStaleReviewsOnPush ||= reviews.dismiss_stale_reviews;
	}

	const checks = protection.required_status_checks;
	if (checks !== undefined) {
		result.requireUpToDateBranch ||= checks.strict ?? false;
		for (const context of checks.contexts) {
			addUnique(result.requiredStatusChecks, context);
		}
		for (const check of checks.checks ?? []) {
			addUnique(result.requiredStatusChecks, check.context);
		}
	}

	result.requireConversationResolution ||= protection.required_conversation_resolution?.enabled ?? false;

	if (protection.restrictions !== undefined && protection.restrictions !== null) {
		addUnique(result.unverifiableRules, 'push_restrictions');
	}
	if (protection.lock_branch?.enabled === true) {
		addUnique(result.unverifiableRules, 'lock_branch');
	}
	if (protection.required_signatures?.enabled === true) {
		addUnique(result.unverifiableRules, 'required_signatures');
	}
}

function isGithubError(error: unknown, kinds: GithubErrorKind[]): boolean {
	return error instanceof GithubError && kinds.includes(error.kind);
}

async function readClassicProtection(
	octokit: Octokit,
	result: GithubBranchRules,
	{ owner, name }: GithubRepositoryRef,
	branch: string,
): Promise<void> {
	try {
		const { data } = await octokit.rest.repos.getBranchProtection({ owner, repo: name, branch });
		applyClassicProtection(result, data);
	} catch (error) {
		if (isGithubError(error, [GithubErrorKind.NOT_FOUND])) {
			return;
		}
		if (isGithubError(error, [GithubErrorKind.FORBIDDEN])) {
			addUnique(result.unverifiableRules, CLASSIC_PROTECTION);
			return;
		}
		throw error;
	}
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
			const result = emptyBranchRules();
			applyRulesets(result, rules);

			const { data } = await this.octokit.rest.repos.getBranch({ owner, repo: name, branch });
			if (data.protected) {
				await readClassicProtection(this.octokit, result, { owner, name }, branch);
			}
			return result;
		} catch (error) {
			if (isGithubError(error, [GithubErrorKind.FORBIDDEN, GithubErrorKind.NOT_FOUND])) {
				return null;
			}
			throw error;
		}
	}

	lastRateLimit(): GithubRateLimit | null {
		return this.rateLimit.current();
	}
}
