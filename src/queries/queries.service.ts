import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, SelectQueryBuilder } from 'typeorm';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { scopeToProjects } from '@/auth/project-scope.js';
import { pageOf, paginate, sortDirection, type Page, type PaginationQueryDto } from '@/common/pagination.js';
import { addBusinessHours } from '@/notifications/business-calendar.js';
import type { NotificationSettings } from '@/notifications/notification-schedule.js';
import { NOTIFICATION_SETTINGS } from '@/notifications/notification-settings.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import type { OverdueQueryDto } from './dto/overdue-query.dto.js';
import { PULL_REQUEST_SORTABLE, type PullRequestsQueryDto } from './dto/pull-requests-query.dto.js';
import {
	toMyPendingActionItem,
	toProjectItem,
	toPullRequestItem,
	type MyPendingActionItem,
	type OverduePendingActionItem,
	type ProjectItem,
	type PullRequestItem,
} from './query-items.js';

@Injectable()
export class QueriesService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		@Inject(NOTIFICATION_SETTINGS) private readonly settings: NotificationSettings,
		private readonly access: AccessPolicy,
	) {}

	projects(user: AuthenticatedUser, query: PaginationQueryDto): Promise<Page<ProjectItem>> {
		const projects = this.access
			.visibleProjects(user)
			.orderBy('project.name', 'ASC')
			.addOrderBy('project.id', 'ASC');
		return paginate(projects, query, toProjectItem);
	}

	async pullRequests(projectId: string, query: PullRequestsQueryDto): Promise<Page<PullRequestItem>> {
		const pullRequests = this.pullRequestQuery()
			.where('repository.project_id = :projectId', { projectId })
			.andWhere('pr.state = :state', { state: query.state })
			.orderBy(PULL_REQUEST_SORTABLE[query.sort], sortDirection(query.direction), 'NULLS LAST')
			.addOrderBy('pr.id', 'ASC');
		if (query.author !== undefined) {
			pullRequests.andWhere('LOWER(pr.authorLogin) = LOWER(:author)', { author: query.author });
		}
		if (query.pendingType !== undefined) {
			pullRequests.andWhere(
				`EXISTS (SELECT 1 FROM pending_actions filter_action WHERE filter_action.pull_request_id = pr.id AND filter_action.status = :open AND filter_action.type = :pendingType)`,
				{ open: PendingActionStatus.OPEN, pendingType: query.pendingType },
			);
		}
		const page = await paginate(pullRequests, query, (pullRequest) => pullRequest);
		const pending = await this.openPendingActions(page.data.map((pullRequest) => pullRequest.id));
		return {
			...page,
			data: page.data.map((pullRequest) => toPullRequestItem(pullRequest, pending.get(pullRequest.id) ?? [])),
		};
	}

	async pullRequest(id: string): Promise<PullRequestItem> {
		const pullRequest = await this.pullRequestQuery().where('pr.id = :id', { id }).getOne();
		if (pullRequest === null) {
			throw new NotFoundException();
		}
		const pending = await this.openPendingActions([id]);
		return toPullRequestItem(pullRequest, pending.get(id) ?? []);
	}

	myPendingActions(user: AuthenticatedUser, query: PaginationQueryDto): Promise<Page<MyPendingActionItem>> {
		const actions = this.pendingActionQuery()
			.andWhere('action.responsibleUserId = :userId', { userId: user.id })
			.orderBy('action.pendingSince', 'ASC')
			.addOrderBy('action.id', 'ASC');
		scopeToProjects(actions, 'repository.project_id', user);
		return paginate(actions, query, toMyPendingActionItem);
	}

	async overdue(
		user: AuthenticatedUser,
		query: OverdueQueryDto,
		now = new Date(),
	): Promise<Page<OverduePendingActionItem>> {
		const actions = this.pendingActionQuery().leftJoinAndSelect('action.responsibleUser', 'responsible');
		scopeToProjects(actions, 'repository.project_id', user);
		if (query.projectId !== undefined) {
			actions.andWhere('repository.project_id = :projectId', { projectId: query.projectId });
		}
		if (query.responsibleUserId !== undefined) {
			actions.andWhere('action.responsibleUserId = :responsibleUserId', {
				responsibleUserId: query.responsibleUserId,
			});
		}
		const overdue = (await actions.getMany())
			.map((action) => ({
				action,
				overdueSince: addBusinessHours(
					action.pendingSince,
					this.settings.slaHours[action.type],
					this.settings.calendar,
				),
			}))
			.filter(({ overdueSince }) => overdueSince <= now)
			.toSorted(
				(a, b) => a.overdueSince.getTime() - b.overdueSince.getTime() || a.action.id.localeCompare(b.action.id),
			)
			.map(({ action, overdueSince }) => ({
				...toMyPendingActionItem(action),
				overdueSince,
				responsibleName: action.responsibleUser?.name ?? null,
			}));
		return pageOf(overdue, query);
	}

	private pullRequestQuery(): SelectQueryBuilder<PullRequest> {
		return this.dataSource
			.getRepository(PullRequest)
			.createQueryBuilder('pr')
			.innerJoinAndSelect('pr.repository', 'repository')
			.innerJoinAndSelect('repository.project', 'project');
	}

	private pendingActionQuery(): SelectQueryBuilder<PendingAction> {
		return this.dataSource
			.getRepository(PendingAction)
			.createQueryBuilder('action')
			.innerJoinAndSelect('action.pullRequest', 'pr')
			.innerJoinAndSelect('pr.repository', 'repository')
			.innerJoinAndSelect('repository.project', 'project')
			.where('action.status = :open', { open: PendingActionStatus.OPEN });
	}

	private async openPendingActions(pullRequestIds: string[]): Promise<Map<string, PendingAction[]>> {
		const grouped = new Map<string, PendingAction[]>();
		if (pullRequestIds.length === 0) {
			return grouped;
		}
		const actions = await this.dataSource
			.getRepository(PendingAction)
			.createQueryBuilder('action')
			.where('action.pullRequestId IN (:...pullRequestIds)', { pullRequestIds })
			.andWhere('action.status = :open', { open: PendingActionStatus.OPEN })
			.orderBy('action.pendingSince', 'ASC')
			.addOrderBy('action.id', 'ASC')
			.getMany();
		for (const action of actions) {
			grouped.set(action.pullRequestId, [...(grouped.get(action.pullRequestId) ?? []), action]);
		}
		return grouped;
	}
}
