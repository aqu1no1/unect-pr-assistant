export const GITHUB_READ_PORT = Symbol('GITHUB_READ_PORT');

export interface GithubRepositoryRef {
	owner: string;
	name: string;
}

export interface GithubUserRef {
	id: string;
	login: string;
}

export interface GithubTeamRef {
	id: string;
	slug: string;
}

export interface GithubPullRequestSummary {
	number: number;
	title: string;
	state: 'open' | 'closed';
	draft: boolean;
	merged: boolean;
	author: GithubUserRef;
	headSha: string;
	baseRef: string;
	createdAt: Date;
	updatedAt: Date;
	closedAt: Date | null;
	mergedAt: Date | null;
}

export interface GithubPullRequest extends GithubPullRequestSummary {
	mergeable: boolean | null;
	mergeableState: string;
}

export type GithubReviewState = 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';

export interface GithubReview {
	id: string;
	reviewer: GithubUserRef | null;
	state: GithubReviewState;
	commitId: string | null;
	submittedAt: Date | null;
}

export interface GithubRequestedReviewers {
	users: GithubUserRef[];
	teams: GithubTeamRef[];
}

export interface GithubCheckRun {
	name: string;
	status: string;
	conclusion: string | null;
}

export interface GithubCommitStatus {
	context: string;
	state: 'error' | 'failure' | 'pending' | 'success';
}

export interface GithubCommitChecks {
	sha: string;
	checkRuns: GithubCheckRun[];
	statuses: GithubCommitStatus[];
}

export interface GithubBranchRules {
	requiredApprovingReviewCount: number;
	requiredStatusChecks: string[];
	requireUpToDateBranch: boolean;
	requireCodeOwnerReview: boolean;
	requireLastPushApproval: boolean;
	requireConversationResolution: boolean;
	dismissStaleReviewsOnPush: boolean;
	mergeQueue: boolean;
	unverifiableRules: string[];
}

export interface GithubRateLimit {
	limit: number;
	remaining: number;
	resetAt: Date;
}

export interface GithubReadPort {
	listOpenPullRequests(repository: GithubRepositoryRef): Promise<GithubPullRequestSummary[]>;
	getPullRequest(repository: GithubRepositoryRef, number: number): Promise<GithubPullRequest>;
	listReviews(repository: GithubRepositoryRef, number: number): Promise<GithubReview[]>;
	listRequestedReviewers(repository: GithubRepositoryRef, number: number): Promise<GithubRequestedReviewers>;
	getCommitChecks(repository: GithubRepositoryRef, sha: string): Promise<GithubCommitChecks>;
	getBranchRules(repository: GithubRepositoryRef, branch: string): Promise<GithubBranchRules | null>;
	lastRateLimit(): GithubRateLimit | null;
}
