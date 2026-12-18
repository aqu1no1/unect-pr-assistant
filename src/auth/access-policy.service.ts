import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type ObjectLiteral, type SelectQueryBuilder } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import type { AuthenticatedUser } from './authenticated-user.js';
import { ProjectResource } from './project-resource.enum.js';
import { projectAccessCondition, SCOPE_PARAMETERS, scopeToProjects } from './project-scope.js';

interface ScopedQuery {
	query: SelectQueryBuilder<ObjectLiteral>;
	projectColumn: string;
}

@Injectable()
export class AccessPolicy {
	constructor(private readonly dataSource: DataSource) {}

	canAccessProject(user: AuthenticatedUser, projectId: string): Promise<boolean> {
		return this.canAccess(user, ProjectResource.PROJECT, projectId);
	}

	async canAccess(user: AuthenticatedUser, resource: ProjectResource, resourceId: string): Promise<boolean> {
		if (user.status !== UserStatus.ACTIVE || !isUuid(resourceId)) {
			return false;
		}
		const { query, projectColumn } = this.resourceQuery(resource, resourceId);
		return scopeToProjects(query, projectColumn, user).getExists();
	}

	async assertCanAccess(user: AuthenticatedUser, resource: ProjectResource, resourceId: string): Promise<void> {
		if (!(await this.canAccess(user, resource, resourceId))) {
			throw new NotFoundException();
		}
	}

	visibleProjects(user: AuthenticatedUser): SelectQueryBuilder<Project> {
		return scopeToProjects(
			this.dataSource.getRepository(Project).createQueryBuilder('project'),
			'project.id',
			user,
		);
	}

	async visibleProjectIds(user: AuthenticatedUser): Promise<string[]> {
		if (user.status !== UserStatus.ACTIVE) {
			return [];
		}
		const projects = await this.visibleProjects(user).select('project.id').orderBy('project.id', 'ASC').getMany();
		return projects.map((project) => project.id);
	}

	async canReceivePendingActionNotice(userId: string, pendingActionId: string): Promise<boolean> {
		if (!isUuid(userId) || !isUuid(pendingActionId)) {
			return false;
		}
		const { query, projectColumn } = this.resourceQuery(ProjectResource.PENDING_ACTION, pendingActionId);
		return scopeToProjects(query, projectColumn, { id: userId }).getExists();
	}

	async canDeliverNotification(notificationId: string): Promise<boolean> {
		if (!isUuid(notificationId)) {
			return false;
		}
		return this.dataSource
			.getRepository(Notification)
			.createQueryBuilder('notification')
			.innerJoin('notification.pendingAction', 'pending_action')
			.innerJoin('pending_action.pullRequest', 'pull_request')
			.innerJoin('pull_request.repository', 'repository')
			.where('notification.id = :notificationId', { notificationId })
			.andWhere(
				`(${projectAccessCondition('repository.project_id', 'notification.recipient_user_id')})`,
				SCOPE_PARAMETERS,
			)
			.getExists();
	}

	private resourceQuery(resource: ProjectResource, resourceId: string): ScopedQuery {
		if (resource === ProjectResource.PROJECT) {
			return {
				query: this.dataSource
					.getRepository(Project)
					.createQueryBuilder('project')
					.where('project.id = :resourceId', { resourceId }),
				projectColumn: 'project.id',
			};
		}
		if (resource === ProjectResource.REPOSITORY) {
			return {
				query: this.dataSource
					.getRepository(Repository)
					.createQueryBuilder('repository')
					.where('repository.id = :resourceId', { resourceId }),
				projectColumn: 'repository.project_id',
			};
		}
		if (resource === ProjectResource.PULL_REQUEST) {
			return {
				query: this.dataSource
					.getRepository(PullRequest)
					.createQueryBuilder('pull_request')
					.innerJoin('pull_request.repository', 'repository')
					.where('pull_request.id = :resourceId', { resourceId }),
				projectColumn: 'repository.project_id',
			};
		}
		return {
			query: this.dataSource
				.getRepository(PendingAction)
				.createQueryBuilder('pending_action')
				.innerJoin('pending_action.pullRequest', 'pull_request')
				.innerJoin('pull_request.repository', 'repository')
				.where('pending_action.id = :resourceId', { resourceId }),
			projectColumn: 'repository.project_id',
		};
	}
}
