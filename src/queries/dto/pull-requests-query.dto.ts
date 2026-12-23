import { IsEnum, IsIn, IsOptional, Matches } from 'class-validator';
import { GITHUB_LOGIN } from '@/github/github-identifiers.js';
import { SortedPaginationQueryDto } from '@/common/pagination.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';

export const PULL_REQUEST_SORTABLE = {
	updatedAt: 'pr.githubUpdatedAt',
	openedAt: 'pr.openedAt',
	number: 'pr.number',
} as const;

export class PullRequestsQueryDto extends SortedPaginationQueryDto {
	@IsOptional()
	@IsEnum(PullRequestState)
	state: PullRequestState = PullRequestState.OPEN;

	@IsOptional()
	@Matches(GITHUB_LOGIN)
	author?: string;

	@IsOptional()
	@IsEnum(PendingActionType)
	pendingType?: PendingActionType;

	@IsOptional()
	@IsIn(Object.keys(PULL_REQUEST_SORTABLE))
	sort: keyof typeof PULL_REQUEST_SORTABLE = 'updatedAt';
}
