import type { ProjectMember } from '@/projects/entities/project-member.entity.js';
import type { Project } from '@/projects/entities/project.entity.js';
import type { Repository } from '@/repositories/entities/repository.entity.js';
import type { User } from '@/users/entities/user.entity.js';

export function toAdminUser(user: User) {
	return {
		id: user.id,
		name: user.name,
		role: user.role,
		status: user.status,
		githubUserId: user.githubUserId,
		githubLogin: user.githubLogin,
		telegramLinked: user.telegramUserId !== null,
	};
}

export function toAdminProject(project: Project) {
	return {
		id: project.id,
		name: project.name,
		status: project.status,
		requiredApprovals: project.requiredApprovals,
		mergeOwnerUserId: project.mergeOwnerUserId,
		notifyTeamReviews: project.notifyTeamReviews,
		exposePrTitle: project.exposePrTitle,
	};
}

export function toAdminRepository(repository: Repository) {
	return {
		id: repository.id,
		projectId: repository.projectId,
		githubRepositoryId: repository.githubRepositoryId,
		installationId: repository.installationId,
		fullName: repository.fullName,
		requiredChecks: repository.requiredChecks,
		lastSyncedAt: repository.lastSyncedAt,
		staleSince: repository.staleSince,
	};
}

export function toAdminMember(member: ProjectMember) {
	return {
		id: member.id,
		projectId: member.projectId,
		userId: member.userId,
		status: member.status,
		startedAt: member.startedAt,
		endedAt: member.endedAt,
	};
}

export type AdminUser = ReturnType<typeof toAdminUser>;
export type AdminProject = ReturnType<typeof toAdminProject>;
export type AdminRepository = ReturnType<typeof toAdminRepository>;
export type AdminMember = ReturnType<typeof toAdminMember>;
