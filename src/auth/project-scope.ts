import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import type { AuthenticatedUser } from './authenticated-user.js';
import { GLOBAL_ROLES } from './global-roles.js';

const COLUMN_PATTERN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;

export const SCOPE_PARAMETERS = {
	scopeActiveUser: UserStatus.ACTIVE,
	scopeActiveProject: ProjectStatus.ACTIVE,
	scopeActiveMember: ProjectMemberStatus.ACTIVE,
	scopeGlobalRoles: [...GLOBAL_ROLES],
};

function assertColumn(column: string): string {
	if (!COLUMN_PATTERN.test(column)) {
		throw new Error(`Coluna de escopo inválida: ${column}`);
	}
	return column;
}

function accessSql(project: string, user: string): string {
	return [
		`EXISTS (SELECT 1 FROM projects scope_project WHERE scope_project.id = ${project} AND scope_project.status = :scopeActiveProject)`,
		`EXISTS (SELECT 1 FROM users scope_user WHERE scope_user.id = ${user} AND scope_user.status = :scopeActiveUser AND (scope_user.role IN (:...scopeGlobalRoles) OR EXISTS (SELECT 1 FROM project_members scope_member WHERE scope_member.project_id = ${project} AND scope_member.user_id = scope_user.id AND scope_member.status = :scopeActiveMember)))`,
	].join(' AND ');
}

export function projectAccessCondition(projectColumn: string, userColumn: string): string {
	return accessSql(assertColumn(projectColumn), assertColumn(userColumn));
}

export function scopeToProjects<T extends ObjectLiteral>(
	qb: SelectQueryBuilder<T>,
	projectColumn: string,
	user: Pick<AuthenticatedUser, 'id'>,
): SelectQueryBuilder<T> {
	return qb.andWhere(`(${accessSql(assertColumn(projectColumn), ':scopeUserId')})`, {
		...SCOPE_PARAMETERS,
		scopeUserId: user.id,
	});
}
