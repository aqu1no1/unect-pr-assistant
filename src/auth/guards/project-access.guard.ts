import {
	Injectable,
	NotFoundException,
	UnauthorizedException,
	type CanActivate,
	type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import type { AuthenticatedRequest } from '@/auth/authenticated-user.js';
import { IS_PUBLIC } from '@/auth/decorators/public.decorator.js';
import { ProjectAccess } from '@/auth/decorators/project-access.decorator.js';

@Injectable()
export class ProjectAccessGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly policy: AccessPolicy,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const targets = [context.getHandler(), context.getClass()];
		if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets) === true) {
			return true;
		}
		const rule = this.reflector.getAllAndOverride(ProjectAccess, targets);
		if (rule === undefined) {
			return true;
		}
		const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
		if (request.user === undefined) {
			throw new UnauthorizedException();
		}
		const resourceId: unknown = request.params[rule.param];
		if (typeof resourceId !== 'string') {
			throw new NotFoundException();
		}
		await this.policy.assertCanAccess(request.user, rule.resource, resourceId);
		return true;
	}
}
