import type { Request } from 'express';
import type { UserRole } from '@/users/enums/user-role.enum.js';
import type { UserStatus } from '@/users/enums/user-status.enum.js';

export interface AuthenticatedUser {
	id: string;
	role: UserRole;
	status: UserStatus;
}

export interface AuthenticatedRequest extends Request {
	user?: AuthenticatedUser;
}
