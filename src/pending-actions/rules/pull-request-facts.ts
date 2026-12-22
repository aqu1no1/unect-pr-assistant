import type { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import type { ReviewState } from '@/pull-requests/enums/review-state.enum.js';

export enum CheckOutcome {
	SUCCESS = 'SUCCESS',
	FAILURE = 'FAILURE',
	PENDING = 'PENDING',
}

export interface ReviewFact {
	reviewerGithubId: string;
	state: ReviewState;
	commitId: string | null;
	submittedAt: Date;
}

export interface CheckFact {
	name: string;
	outcome: CheckOutcome;
}

export interface BranchRulesFact {
	requiredApprovingReviewCount: number;
	requiredStatusChecks: string[];
	requireCodeOwnerReview: boolean;
	requireLastPushApproval: boolean;
	requireConversationResolution: boolean;
	mergeQueue: boolean;
	unverifiableRules: string[];
}

export interface PullRequestFacts {
	state: PullRequestState;
	draft: boolean;
	authorGithubId: string;
	headSha: string;
	mergeable: boolean | null;
	mergeableState: string;
	requestedUserIds: string[];
	requestedTeamIds: string[];
	reviews: ReviewFact[];
	checks: CheckFact[] | null;
	requiredChecks: string[];
	branchRules: BranchRulesFact | null;
	requiredApprovals: number;
	mergeOwnerGithubId: string | null;
}
