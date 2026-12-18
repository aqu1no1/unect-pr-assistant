import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { Public } from '@/auth/decorators/public.decorator.js';
import { Roles } from '@/auth/decorators/roles.decorator.js';
import { httpContext } from '@/auth/testing/execution-context.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { RolesGuard } from './roles.guard.js';

class UndeclaredController {
	handler(): void {}
}

@Roles([UserRole.DEVELOPMENT_MANAGER, UserRole.PROJECT_DIRECTOR])
class ManagementController {
	handler(): void {}

	@Roles([UserRole.MEMBER])
	memberOnly(): void {}

	@Public()
	open(): void {}
}

function user(role: UserRole, status = UserStatus.ACTIVE): AuthenticatedUser {
	return { id: '0193f1a0-0000-7000-8000-000000000001', role, status };
}

const guard = new RolesGuard(new Reflector());

function run(controller: new () => object, handler: string, authenticated: AuthenticatedUser | undefined): boolean {
	return guard.canActivate(httpContext(controller, handler, { user: authenticated, params: {} }));
}

describe('RolesGuard', () => {
	it('nega rota sem @Public() nem @Roles(), mesmo para gestor', () => {
		expect(() => run(UndeclaredController, 'handler', user(UserRole.PROJECT_DIRECTOR))).toThrow(ForbiddenException);
	});

	it('libera rota @Public() sem usuário', () => {
		expect(run(ManagementController, 'open', undefined)).toBe(true);
	});

	it('exige usuário autenticado em rota com @Roles()', () => {
		expect(() => run(ManagementController, 'handler', undefined)).toThrow(UnauthorizedException);
	});

	it.each([UserRole.DEVELOPMENT_MANAGER, UserRole.PROJECT_DIRECTOR])('libera %s na rota de gestão', (role) => {
		expect(run(ManagementController, 'handler', user(role))).toBe(true);
	});

	it('nega assessor na rota de gestão', () => {
		expect(() => run(ManagementController, 'handler', user(UserRole.MEMBER))).toThrow(ForbiddenException);
	});

	it('dá prioridade ao @Roles() do método sobre o da classe', () => {
		expect(run(ManagementController, 'memberOnly', user(UserRole.MEMBER))).toBe(true);
		expect(() => run(ManagementController, 'memberOnly', user(UserRole.DEVELOPMENT_MANAGER))).toThrow(
			ForbiddenException,
		);
	});

	it.each(Object.values(UserRole))('nega %s inativo em qualquer rota com papel', (role) => {
		expect(() => run(ManagementController, 'handler', user(role, UserStatus.INACTIVE))).toThrow(ForbiddenException);
		expect(() => run(ManagementController, 'memberOnly', user(role, UserStatus.INACTIVE))).toThrow(
			ForbiddenException,
		);
	});
});
