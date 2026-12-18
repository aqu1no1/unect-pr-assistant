import type { Mock } from 'vitest';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { ProjectAccess } from '@/auth/decorators/project-access.decorator.js';
import { Public } from '@/auth/decorators/public.decorator.js';
import { ProjectResource } from '@/auth/project-resource.enum.js';
import { httpContext, type FakeRequest } from '@/auth/testing/execution-context.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { ProjectAccessGuard } from './project-access.guard.js';

class PullRequestsController {
	list(): void {}

	@ProjectAccess({ resource: ProjectResource.PULL_REQUEST, param: 'id' })
	show(): void {}

	@Public()
	@ProjectAccess({ resource: ProjectResource.PULL_REQUEST, param: 'id' })
	open(): void {}
}

const member: AuthenticatedUser = {
	id: '0193f1a0-0000-7000-8000-000000000001',
	role: UserRole.MEMBER,
	status: UserStatus.ACTIVE,
};
const pullRequestId = '0193f1a0-0000-7000-8000-0000000000aa';

function setup(allowed: boolean): {
	guard: ProjectAccessGuard;
	assertCanAccess: Mock<AccessPolicy['assertCanAccess']>;
} {
	const assertCanAccess = vi.fn<AccessPolicy['assertCanAccess']>(async () => {
		if (!allowed) {
			throw new NotFoundException();
		}
	});
	const policy = new AccessPolicy(new DataSource({ type: 'postgres' }));
	policy.assertCanAccess = assertCanAccess;
	return { guard: new ProjectAccessGuard(new Reflector(), policy), assertCanAccess };
}

function context(handler: string, request: FakeRequest): ReturnType<typeof httpContext> {
	return httpContext(PullRequestsController, handler, request);
}

describe('ProjectAccessGuard', () => {
	it('deixa passar rota sem regra de projeto', async () => {
		const { guard, assertCanAccess } = setup(false);

		await expect(guard.canActivate(context('list', { user: member, params: {} }))).resolves.toBe(true);
		expect(assertCanAccess).not.toHaveBeenCalled();
	});

	it('deixa passar rota pública sem consultar a política', async () => {
		const { guard, assertCanAccess } = setup(false);

		await expect(guard.canActivate(context('open', { params: { id: pullRequestId } }))).resolves.toBe(true);
		expect(assertCanAccess).not.toHaveBeenCalled();
	});

	it('resolve o recurso pela política central com o parâmetro da rota', async () => {
		const { guard, assertCanAccess } = setup(true);

		await expect(guard.canActivate(context('show', { user: member, params: { id: pullRequestId } }))).resolves.toBe(
			true,
		);
		expect(assertCanAccess).toHaveBeenCalledWith(member, ProjectResource.PULL_REQUEST, pullRequestId);
	});

	it('responde 404 quando a política nega', async () => {
		const { guard } = setup(false);

		await expect(
			guard.canActivate(context('show', { user: member, params: { id: pullRequestId } })),
		).rejects.toBeInstanceOf(NotFoundException);
	});

	it('responde 404 quando o parâmetro não veio', async () => {
		const { guard } = setup(true);

		await expect(guard.canActivate(context('show', { user: member, params: {} }))).rejects.toBeInstanceOf(
			NotFoundException,
		);
	});

	it('exige usuário autenticado', async () => {
		const { guard } = setup(true);

		await expect(guard.canActivate(context('show', { params: { id: pullRequestId } }))).rejects.toBeInstanceOf(
			UnauthorizedException,
		);
	});
});
