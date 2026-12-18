import { UserRole } from '@/users/enums/user-role.enum.js';

export const GLOBAL_ROLES: readonly UserRole[] = [UserRole.DEVELOPMENT_MANAGER, UserRole.PROJECT_DIRECTOR];

export const ALL_ROLES: readonly UserRole[] = Object.values(UserRole);

export function hasGlobalView(role: UserRole): boolean {
	return GLOBAL_ROLES.includes(role);
}
