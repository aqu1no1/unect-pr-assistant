import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { AuditAction } from '@/audit/enums/audit-action.enum.js';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { translateConstraintErrors } from '@/common/database-errors.js';
import { paginate, type Page, type PaginationQueryDto } from '@/common/pagination.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { PrSyncProducer } from '@/pull-requests/pr-sync.producer.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import {
	toAdminMember,
	toAdminProject,
	toAdminRepository,
	toAdminUser,
	type AdminMember,
	type AdminProject,
	type AdminRepository,
	type AdminUser,
} from './admin-items.js';
import type { CreateProjectDto, UpdateProjectDto } from './dto/project.dto.js';
import type { CreateRepositoryDto, UpdateRepositoryDto } from './dto/repository.dto.js';
import type { CreateUserDto, UpdateUserDto } from './dto/user.dto.js';

interface AuditEntry {
	action: AuditAction;
	resourceType: string;
	resourceId: string;
	metadata?: Record<string, unknown>;
}

function changedFields(changes: object): string[] {
	return Object.entries(changes)
		.filter(([, value]) => value !== undefined)
		.map(([field]) => field)
		.toSorted();
}

@Injectable()
export class AdminService {
	private readonly logger = new Logger(AdminService.name);

	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly prSync: PrSyncProducer,
	) {}

	users(query: PaginationQueryDto): Promise<Page<AdminUser>> {
		const users = this.dataSource
			.getRepository(User)
			.createQueryBuilder('user')
			.orderBy('user.name', 'ASC')
			.addOrderBy('user.id', 'ASC');
		return paginate(users, query, toAdminUser);
	}

	createUser(actor: AuthenticatedUser, dto: CreateUserDto): Promise<AdminUser> {
		return this.write(actor, async (manager) => {
			const user = await manager.save(User, manager.create(User, dto));
			return {
				result: toAdminUser(user),
				audit: {
					action: AuditAction.USER_CREATED,
					resourceType: 'user',
					resourceId: user.id,
					metadata: { role: user.role },
				},
			};
		});
	}

	updateUser(actor: AuthenticatedUser, id: string, dto: UpdateUserDto): Promise<AdminUser> {
		if (id === actor.id && (dto.role !== undefined || dto.status !== undefined)) {
			throw new ForbiddenException();
		}
		return this.write(actor, async (manager) => {
			const user = await this.found(
				manager.findOne(User, { where: { id }, lock: { mode: 'pessimistic_write' } }),
			);
			const saved = await manager.save(User, manager.merge(User, user, dto));
			return {
				result: toAdminUser(saved),
				audit: {
					action: AuditAction.USER_UPDATED,
					resourceType: 'user',
					resourceId: id,
					metadata: { fields: changedFields(dto), role: dto.role, status: dto.status },
				},
			};
		});
	}

	projects(query: PaginationQueryDto): Promise<Page<AdminProject>> {
		const projects = this.dataSource
			.getRepository(Project)
			.createQueryBuilder('project')
			.orderBy('project.name', 'ASC')
			.addOrderBy('project.id', 'ASC');
		return paginate(projects, query, toAdminProject);
	}

	createProject(actor: AuthenticatedUser, dto: CreateProjectDto): Promise<AdminProject> {
		return this.write(actor, async (manager) => {
			const project = await manager.save(Project, manager.create(Project, dto));
			return {
				result: toAdminProject(project),
				audit: { action: AuditAction.PROJECT_CREATED, resourceType: 'project', resourceId: project.id },
			};
		});
	}

	updateProject(actor: AuthenticatedUser, id: string, dto: UpdateProjectDto): Promise<AdminProject> {
		return this.write(actor, async (manager) => {
			const project = await this.found(
				manager.findOne(Project, { where: { id }, lock: { mode: 'pessimistic_write' } }),
			);
			const saved = await manager.save(Project, manager.merge(Project, project, dto));
			return {
				result: toAdminProject(saved),
				audit: {
					action: AuditAction.PROJECT_UPDATED,
					resourceType: 'project',
					resourceId: id,
					metadata: { fields: changedFields(dto), status: dto.status },
				},
			};
		});
	}

	async repositories(projectId: string, query: PaginationQueryDto): Promise<Page<AdminRepository>> {
		await this.found(this.dataSource.getRepository(Project).findOneBy({ id: projectId }));
		const repositories = this.dataSource
			.getRepository(Repository)
			.createQueryBuilder('repository')
			.where('repository.projectId = :projectId', { projectId })
			.orderBy('repository.fullName', 'ASC')
			.addOrderBy('repository.id', 'ASC');
		return paginate(repositories, query, toAdminRepository);
	}

	async createRepository(
		actor: AuthenticatedUser,
		projectId: string,
		dto: CreateRepositoryDto,
	): Promise<AdminRepository> {
		const created = await this.write(actor, async (manager) => {
			await this.found(manager.findOneBy(Project, { id: projectId }));
			const repository = await manager.save(
				Repository,
				manager.create(Repository, {
					projectId,
					githubRepositoryId: dto.githubRepositoryId,
					installationId: dto.installationId,
					fullName: dto.fullName,
					requiredChecks: dto.requiredChecks,
				}),
			);
			return {
				result: toAdminRepository(repository),
				audit: {
					action: AuditAction.REPOSITORY_CREATED,
					resourceType: 'repository',
					resourceId: repository.id,
					metadata: { projectId, fullName: repository.fullName },
				},
			};
		});
		await this.syncLater(created.id);
		return created;
	}

	updateRepository(actor: AuthenticatedUser, id: string, dto: UpdateRepositoryDto): Promise<AdminRepository> {
		return this.write(actor, async (manager) => {
			const repository = await this.found(
				manager.findOne(Repository, { where: { id }, lock: { mode: 'pessimistic_write' } }),
			);
			const saved = await manager.save(Repository, manager.merge(Repository, repository, dto));
			return {
				result: toAdminRepository(saved),
				audit: {
					action: AuditAction.REPOSITORY_UPDATED,
					resourceType: 'repository',
					resourceId: id,
					metadata: { fields: changedFields(dto) },
				},
			};
		});
	}

	async deleteRepository(actor: AuthenticatedUser, id: string): Promise<void> {
		await this.write(actor, async (manager) => {
			const repository = await this.found(manager.findOneBy(Repository, { id }));
			await manager.delete(Repository, { id });
			return {
				result: undefined,
				audit: {
					action: AuditAction.REPOSITORY_DELETED,
					resourceType: 'repository',
					resourceId: id,
					metadata: { projectId: repository.projectId, fullName: repository.fullName },
				},
			};
		});
	}

	async members(projectId: string, query: PaginationQueryDto): Promise<Page<AdminMember>> {
		await this.found(this.dataSource.getRepository(Project).findOneBy({ id: projectId }));
		const members = this.dataSource
			.getRepository(ProjectMember)
			.createQueryBuilder('member')
			.where('member.projectId = :projectId', { projectId })
			.andWhere('member.status = :active', { active: ProjectMemberStatus.ACTIVE })
			.orderBy('member.startedAt', 'ASC')
			.addOrderBy('member.id', 'ASC');
		return paginate(members, query, toAdminMember);
	}

	addMember(actor: AuthenticatedUser, projectId: string, userId: string): Promise<AdminMember> {
		return this.write(actor, async (manager) => {
			await this.found(manager.findOneBy(Project, { id: projectId }));
			await this.found(manager.findOneBy(User, { id: userId }));
			const member = await manager.save(
				ProjectMember,
				manager.create(ProjectMember, { projectId, userId, status: ProjectMemberStatus.ACTIVE }),
			);
			return {
				result: toAdminMember(member),
				audit: {
					action: AuditAction.MEMBERSHIP_STARTED,
					resourceType: 'project_member',
					resourceId: member.id,
					metadata: { projectId, userId },
				},
			};
		});
	}

	async endMember(actor: AuthenticatedUser, projectId: string, userId: string): Promise<void> {
		await this.write(actor, async (manager) => {
			const member = await this.found(
				manager.findOne(ProjectMember, {
					where: { projectId, userId, status: ProjectMemberStatus.ACTIVE },
					lock: { mode: 'pessimistic_write' },
				}),
			);
			await manager.update(
				ProjectMember,
				{ id: member.id },
				{ status: ProjectMemberStatus.ENDED, endedAt: () => 'GREATEST(now(), "started_at")' },
			);
			return {
				result: undefined,
				audit: {
					action: AuditAction.MEMBERSHIP_ENDED,
					resourceType: 'project_member',
					resourceId: member.id,
					metadata: { projectId, userId },
				},
			};
		});
	}

	private async write<T>(
		actor: AuthenticatedUser,
		change: (manager: EntityManager) => Promise<{ result: T; audit: AuditEntry }>,
	): Promise<T> {
		return translateConstraintErrors(() =>
			this.dataSource.transaction(async (manager) => {
				const { result, audit } = await change(manager);
				await manager.save(
					AuditLog,
					manager.create(AuditLog, {
						actorUserId: actor.id,
						action: audit.action,
						resourceType: audit.resourceType,
						resourceId: audit.resourceId,
						metadata: audit.metadata ?? {},
					}),
				);
				return result;
			}),
		);
	}

	private async found<T>(lookup: Promise<T | null>): Promise<T> {
		const value = await lookup;
		if (value === null) {
			throw new NotFoundException();
		}
		return value;
	}

	private async syncLater(repositoryId: string): Promise<void> {
		try {
			await this.prSync.enqueueRepository(repositoryId, `admin-${repositoryId}`);
		} catch (error) {
			this.logger.warn({ repositoryId, err: error }, 'Sincronização inicial fica para a próxima reconciliação');
		}
	}
}
