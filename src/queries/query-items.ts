import type { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import type { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import type { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import type { Project } from '@/projects/entities/project.entity.js';
import type { ProjectStatus } from '@/projects/enums/project-status.enum.js';
import type { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import type { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { pullRequestUrl } from '@/notifications/notification-message.js';

export interface ProjectItem {
	id: string;
	name: string;
	status: ProjectStatus;
}

export interface PendingActionItem {
	id: string;
	type: PendingActionType;
	responsibleKind: ResponsibleKind;
	responsibleUserId: string | null;
	pendingSince: Date;
}

export interface PullRequestItem {
	id: string;
	number: number;
	title: string | null;
	state: PullRequestState;
	draft: boolean;
	authorLogin: string;
	mergeable: boolean | null;
	openedAt: Date;
	updatedAt: Date | null;
	repository: string;
	url: string;
	pendingActions: PendingActionItem[];
}

export interface MyPendingActionItem extends PendingActionItem {
	project: ProjectItem;
	pullRequest: { id: string; number: number; title: string | null; repository: string; url: string };
}

export interface OverduePendingActionItem extends MyPendingActionItem {
	overdueSince: Date;
	responsibleName: string | null;
}

export function toProjectItem(project: Project): ProjectItem {
	return { id: project.id, name: project.name, status: project.status };
}

export function visibleTitle(pullRequest: PullRequest): string | null {
	return pullRequest.repository.project.exposePrTitle ? pullRequest.title : null;
}

export function toPendingActionItem(action: PendingAction): PendingActionItem {
	return {
		id: action.id,
		type: action.type,
		responsibleKind: action.responsibleKind,
		responsibleUserId: action.responsibleUserId,
		pendingSince: action.pendingSince,
	};
}

export function toPullRequestItem(pullRequest: PullRequest, pendingActions: PendingAction[]): PullRequestItem {
	return {
		id: pullRequest.id,
		number: pullRequest.number,
		title: visibleTitle(pullRequest),
		state: pullRequest.state,
		draft: pullRequest.draft,
		authorLogin: pullRequest.authorLogin,
		mergeable: pullRequest.mergeable,
		openedAt: pullRequest.openedAt,
		updatedAt: pullRequest.githubUpdatedAt,
		repository: pullRequest.repository.fullName,
		url: pullRequestUrl(pullRequest.repository.fullName, pullRequest.number),
		pendingActions: pendingActions.map(toPendingActionItem),
	};
}

export function toMyPendingActionItem(action: PendingAction): MyPendingActionItem {
	const { pullRequest } = action;
	return {
		...toPendingActionItem(action),
		project: toProjectItem(pullRequest.repository.project),
		pullRequest: {
			id: pullRequest.id,
			number: pullRequest.number,
			title: visibleTitle(pullRequest),
			repository: pullRequest.repository.fullName,
			url: pullRequestUrl(pullRequest.repository.fullName, pullRequest.number),
		},
	};
}
