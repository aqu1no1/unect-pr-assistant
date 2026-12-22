import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { ReviewState } from '@/pull-requests/enums/review-state.enum.js';
import { CheckOutcome, type CheckFact, type PullRequestFacts, type ReviewFact } from './pull-request-facts.js';

export interface Responsible {
	kind: ResponsibleKind;
	githubId: string;
}

export interface ExpectedPendingAction {
	type: PendingActionType;
	responsible: Responsible;
	since: Date | null;
}

export interface PendingActionEvaluation {
	expected: ExpectedPendingAction[];
	undetermined: PendingActionType[];
}

type Verdict = 'yes' | 'no' | 'unknown';

const DECISIVE_STATES = new Set([ReviewState.APPROVED, ReviewState.CHANGES_REQUESTED, ReviewState.DISMISSED]);

function user(githubId: string): Responsible {
	return { kind: ResponsibleKind.USER, githubId };
}

function latestDecisiveReviews(reviews: ReviewFact[]): ReviewFact[] {
	const latest = new Map<string, ReviewFact>();
	for (const review of reviews) {
		if (!DECISIVE_STATES.has(review.state)) {
			continue;
		}
		const current = latest.get(review.reviewerGithubId);
		if (current === undefined || current.submittedAt <= review.submittedAt) {
			latest.set(review.reviewerGithubId, review);
		}
	}
	return [...latest.values()];
}

function relevantChecks(facts: PullRequestFacts, checks: CheckFact[]): { found: CheckFact[]; missing: boolean } {
	const required = new Set([...facts.requiredChecks, ...(facts.branchRules?.requiredStatusChecks ?? [])]);
	if (required.size === 0) {
		return { found: checks, missing: false };
	}
	const found = checks.filter((check) => required.has(check.name));
	const names = new Set(found.map((check) => check.name));
	return { found, missing: [...required].some((name) => !names.has(name)) };
}

function checksVerdict(facts: PullRequestFacts): { failing: Verdict; passing: Verdict } {
	if (facts.checks === null) {
		return { failing: 'unknown', passing: 'unknown' };
	}
	const { found, missing } = relevantChecks(facts, facts.checks);
	if (found.some((check) => check.outcome === CheckOutcome.FAILURE)) {
		return { failing: 'yes', passing: 'no' };
	}
	if (missing || found.some((check) => check.outcome === CheckOutcome.PENDING)) {
		return { failing: 'unknown', passing: 'unknown' };
	}
	return { failing: 'no', passing: 'yes' };
}

function reviewActions(facts: PullRequestFacts, latest: ReviewFact[]): ExpectedPendingAction[] {
	if (facts.draft) {
		return [];
	}
	const requested = new Set(facts.requestedUserIds.filter((id) => id !== facts.authorGithubId));
	const reReview = latest.filter(
		(review) =>
			review.state === ReviewState.CHANGES_REQUESTED &&
			review.commitId !== facts.headSha &&
			!requested.has(review.reviewerGithubId),
	);
	return [
		...[...requested].map((id) => ({ type: PendingActionType.REVIEW, responsible: user(id), since: null })),
		...reReview.map((review) => ({
			type: PendingActionType.REVIEW,
			responsible: user(review.reviewerGithubId),
			since: null,
		})),
		...facts.requestedTeamIds.map((id) => ({
			type: PendingActionType.REVIEW,
			responsible: { kind: ResponsibleKind.TEAM, githubId: id },
			since: null,
		})),
	];
}

function changesAction(facts: PullRequestFacts, latest: ReviewFact[]): ExpectedPendingAction[] {
	const requested = new Set(facts.requestedUserIds);
	const blocking = latest.filter(
		(review) =>
			review.state === ReviewState.CHANGES_REQUESTED &&
			review.commitId === facts.headSha &&
			!requested.has(review.reviewerGithubId),
	);
	if (blocking.length === 0) {
		return [];
	}
	const since = new Date(Math.max(...blocking.map((review) => review.submittedAt.getTime())));
	return [{ type: PendingActionType.CHANGES, responsible: user(facts.authorGithubId), since }];
}

function approvalsVerdict(facts: PullRequestFacts, latest: ReviewFact[]): Verdict {
	if (latest.some((review) => review.state === ReviewState.CHANGES_REQUESTED)) {
		return 'no';
	}
	const rules = facts.branchRules;
	const approvals = latest.filter(
		(review) =>
			review.state === ReviewState.APPROVED &&
			review.reviewerGithubId !== facts.authorGithubId &&
			(rules?.requireLastPushApproval !== true || review.commitId === facts.headSha),
	);
	const required = Math.max(1, facts.requiredApprovals, rules?.requiredApprovingReviewCount ?? 0);
	return approvals.length >= required ? 'yes' : 'no';
}

function rulesVerdict(facts: PullRequestFacts): Verdict {
	const rules = facts.branchRules;
	if (
		rules === null ||
		rules.mergeQueue ||
		rules.requireCodeOwnerReview ||
		rules.requireConversationResolution ||
		rules.unverifiableRules.length > 0
	) {
		return 'unknown';
	}
	return facts.mergeableState === 'clean' ? 'yes' : 'unknown';
}

function mergeableVerdict(facts: PullRequestFacts): Verdict {
	if (facts.mergeable === null) {
		return 'unknown';
	}
	return facts.mergeable ? 'yes' : 'no';
}

function mergeVerdict(facts: PullRequestFacts, latest: ReviewFact[], passing: Verdict): Verdict {
	if (facts.draft) {
		return 'no';
	}
	const verdicts = [approvalsVerdict(facts, latest), mergeableVerdict(facts), passing, rulesVerdict(facts)];
	if (verdicts.includes('no')) {
		return 'no';
	}
	return verdicts.includes('unknown') ? 'unknown' : 'yes';
}

export function evaluatePendingActions(facts: PullRequestFacts): PendingActionEvaluation {
	if (facts.state !== PullRequestState.OPEN) {
		return { expected: [], undetermined: [] };
	}
	const latest = latestDecisiveReviews(facts.reviews);
	const author = user(facts.authorGithubId);
	const checks = checksVerdict(facts);
	const expected = [...reviewActions(facts, latest), ...changesAction(facts, latest)];
	const undetermined: PendingActionType[] = [];

	const conflict = mergeableVerdict(facts);
	if (conflict === 'no') {
		expected.push({ type: PendingActionType.CONFLICT, responsible: author, since: null });
	} else if (conflict === 'unknown') {
		undetermined.push(PendingActionType.CONFLICT);
	}

	if (checks.failing === 'yes') {
		expected.push({ type: PendingActionType.FAILING_CHECKS, responsible: author, since: null });
	} else if (checks.failing === 'unknown') {
		undetermined.push(PendingActionType.FAILING_CHECKS);
	}

	const merge = mergeVerdict(facts, latest, checks.passing);
	if (merge === 'yes') {
		expected.push({
			type: PendingActionType.MERGE,
			responsible: user(facts.mergeOwnerGithubId ?? facts.authorGithubId),
			since: null,
		});
	} else if (merge === 'unknown') {
		undetermined.push(PendingActionType.MERGE);
	}

	return { expected, undetermined };
}
