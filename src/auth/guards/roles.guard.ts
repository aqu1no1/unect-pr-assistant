import {
	ForbiddenException,
	Injectable,
	UnauthorizedException,
	type CanActivate,
	type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '@/auth/authenticated-user.js';
import { IS_PUBLIC } from '@/auth/decorators/public.decorator.js';
import { Roles } from '@/auth/decorators/roles.decorator.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';

@Injectable()
export class RolesGuard implements CanActivate {
	constructor(private readonly reflector: Reflector) {}

	canActivate(context: ExecutionContext): boolean {
		const targets = [context.getHandler(), context.getClass()];
		if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets) === true) {
			return true;
		}
		const roles = this.reflector.getAllAndOverride(Roles, targets);
		if (roles === undefined) {
			throw new ForbiddenException();
		}
		const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
		if (user === undefined) {
			throw new UnauthorizedException();
		}
		if (user.status !== UserStatus.ACTIVE || !roles.includes(user.role)) {
			throw new ForbiddenException();
		}
		return true;
	}
}
