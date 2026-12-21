import { UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { httpContext } from '@/auth/testing/execution-context.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { currentUserFactory } from './current-user.decorator.js';

class ProbeController {
	handler(): void {}
}

describe('CurrentUser', () => {
	it('devolve o usuário que a autenticação colocou na request', () => {
		const user: AuthenticatedUser = {
			id: '0193f1a0-0000-7000-8000-000000000001',
			role: UserRole.MEMBER,
			status: UserStatus.ACTIVE,
		};

		expect(currentUserFactory(undefined, httpContext(ProbeController, 'handler', { user, params: {} }))).toBe(user);
	});

	it('lança 401 quando não há usuário na request', () => {
		expect(() => currentUserFactory(undefined, httpContext(ProbeController, 'handler', { params: {} }))).toThrow(
			UnauthorizedException,
		);
	});
});
