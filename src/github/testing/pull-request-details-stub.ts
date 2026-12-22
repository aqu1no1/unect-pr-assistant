import type { GithubReadPort } from '@/github/github-read.port.js';

export type PullRequestDetailsStub = Pick<
	GithubReadPort,
	'listReviews' | 'listRequestedReviewers' | 'getCommitChecks' | 'getBranchRules'
>;

export function pullRequestDetailsStub(): PullRequestDetailsStub {
	return {
		listReviews: () => Promise.resolve([]),
		listRequestedReviewers: () => Promise.resolve({ users: [], teams: [] }),
		getCommitChecks: (_, sha) => Promise.resolve({ sha, checkRuns: [], statuses: [] }),
		getBranchRules: () => Promise.resolve(null),
	};
}
