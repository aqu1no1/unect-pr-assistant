import { createParamDecorator, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, AuthenticatedUser } from '@/auth/authenticated-user.js';

export function currentUserFactory(_data: unknown, context: ExecutionContext): AuthenticatedUser {
	const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
	if (user === undefined) {
		throw new UnauthorizedException();
	}
	return user;
}

export const CurrentUser = createParamDecorator(currentUserFactory);
