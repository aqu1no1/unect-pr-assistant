import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { CurrentUser } from '@/auth/decorators/current-user.decorator.js';
import { ProjectAccess } from '@/auth/decorators/project-access.decorator.js';
import { Roles } from '@/auth/decorators/roles.decorator.js';
import { ALL_ROLES, GLOBAL_ROLES } from '@/auth/global-roles.js';
import { ProjectResource } from '@/auth/project-resource.enum.js';
import { PaginationQueryDto, type Page } from '@/common/pagination.js';
import { OverdueQueryDto } from './dto/overdue-query.dto.js';
import { PullRequestsQueryDto } from './dto/pull-requests-query.dto.js';
import { QueriesService } from './queries.service.js';
import type { MyPendingActionItem, OverduePendingActionItem, ProjectItem, PullRequestItem } from './query-items.js';

@Roles(ALL_ROLES)
@Controller()
export class QueriesController {
	constructor(private readonly queries: QueriesService) {}

	@Get('projects')
	projects(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto): Promise<Page<ProjectItem>> {
		return this.queries.projects(user, query);
	}

	@Get('projects/:projectId/pull-requests')
	@ProjectAccess({ resource: ProjectResource.PROJECT, param: 'projectId' })
	pullRequests(
		@Param('projectId', ParseUUIDPipe) projectId: string,
		@Query() query: PullRequestsQueryDto,
	): Promise<Page<PullRequestItem>> {
		return this.queries.pullRequests(projectId, query);
	}

	@Get('pull-requests/:id')
	@ProjectAccess({ resource: ProjectResource.PULL_REQUEST, param: 'id' })
	pullRequest(@Param('id', ParseUUIDPipe) id: string): Promise<PullRequestItem> {
		return this.queries.pullRequest(id);
	}

	@Get('me/pending-actions')
	myPendingActions(
		@CurrentUser() user: AuthenticatedUser,
		@Query() query: PaginationQueryDto,
	): Promise<Page<MyPendingActionItem>> {
		return this.queries.myPendingActions(user, query);
	}

	@Get('management/overdue-pending-actions')
	@Roles(GLOBAL_ROLES)
	overdue(
		@CurrentUser() user: AuthenticatedUser,
		@Query() query: OverdueQueryDto,
	): Promise<Page<OverduePendingActionItem>> {
		return this.queries.overdue(user, query);
	}
}
