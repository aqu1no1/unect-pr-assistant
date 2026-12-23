import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { ProjectResource } from '@/auth/project-resource.enum.js';
import { scopeToProjects } from '@/auth/project-scope.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { createTestDataSource, resetSchema } from '@test/database/test-database.js';
import {
	endMembership,
	saveMembership,
	saveNotification,
	saveUser,
	seedAccessFixture,
	toAuthenticated,
	type AccessFixture,
	type ProjectFixture,
} from './access-fixtures.js';

let dataSource: DataSource;
let policy: AccessPolicy;
let fixture: AccessFixture;

function resources(project: ProjectFixture): [ProjectResource, string][] {
	return [
		[ProjectResource.PROJECT, project.project.id],
		[ProjectResource.REPOSITORY, project.repository.id],
		[ProjectResource.PULL_REQUEST, project.pullRequests[0].id],
		[ProjectResource.PENDING_ACTION, project.pendingAction.id],
	];
}

function scopedPullRequests(user: AuthenticatedUser) {
	const query = dataSource
		.getRepository(PullRequest)
		.createQueryBuilder('pr')
		.innerJoin('pr.repository', 'repository');
	return scopeToProjects(query, 'repository.project_id', user).orderBy('pr.id', 'ASC');
}

async function visibleProjectIds(user: AuthenticatedUser): Promise<string[]> {
	const projects = await policy.visibleProjects(user).select('project.id').orderBy('project.id', 'ASC').getMany();
	return projects.map((project) => project.id);
}

async function rejection(action: Promise<unknown>): Promise<unknown> {
	return action.then(
		() => undefined,
		(reason: unknown) => reason,
	);
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	policy = new AccessPolicy(dataSource);
	fixture = await seedAccessFixture(dataSource);
});

afterAll(async () => {
	await dataSource.destroy();
});

describe('AccessPolicy — assessor de A e C', () => {
	it('lista só os projetos com vínculo ativo, sem B nem projeto arquivado', async () => {
		const ids = await visibleProjectIds(fixture.member);

		expect(ids.toSorted()).toEqual([fixture.a.project.id, fixture.c.project.id].toSorted());
	});

	it('conta e pagina projetos já filtrados na query', async () => {
		const query = policy.visibleProjects(fixture.member).orderBy('project.id', 'ASC');

		expect(await query.getCount()).toBe(2);
		const [page, total] = await query.clone().take(1).skip(1).getManyAndCount();
		expect(total).toBe(2);
		expect(page).toHaveLength(1);
		expect([fixture.a.project.id, fixture.c.project.id]).toContain(page[0].id);
	});

	it('não vê PR de B em listagem, contagem nem paginação', async () => {
		const visible = [...fixture.a.pullRequests, ...fixture.c.pullRequests].map((pr) => pr.id).toSorted();
		const forbidden = new Set(fixture.b.pullRequests.map((pr) => pr.id));

		expect(await scopedPullRequests(fixture.member).getCount()).toBe(visible.length);

		const seen: string[] = [];
		for (let page = 0; page < 3; page++) {
			const [rows, total] = await scopedPullRequests(fixture.member)
				.take(2)
				.skip(page * 2)
				.getManyAndCount();
			expect(total).toBe(visible.length);
			seen.push(...rows.map((row) => row.id));
		}
		expect(seen.toSorted()).toEqual(visible);
		expect(seen.some((id) => forbidden.has(id))).toBe(false);
	});

	it.each(Object.values(ProjectResource))('não acessa %s de B por ID direto', async (resource) => {
		const [, id] = resources(fixture.b).find(([kind]) => kind === resource) ?? [];

		expect(await policy.canAccess(fixture.member, resource, id ?? '')).toBe(false);
	});

	it.each(Object.values(ProjectResource))('acessa %s de A e C por ID direto', async (resource) => {
		for (const project of [fixture.a, fixture.c]) {
			const [, id] = resources(project).find(([kind]) => kind === resource) ?? [];
			expect(await policy.canAccess(fixture.member, resource, id ?? '')).toBe(true);
		}
	});

	it('não acessa projeto arquivado, mesmo com vínculo ativo', async () => {
		expect(await policy.canAccess(fixture.member, ProjectResource.PROJECT, fixture.archived.project.id)).toBe(
			false,
		);
	});

	it('responde igual para projeto proibido e projeto inexistente', async () => {
		const forbidden = await rejection(
			policy.assertCanAccess(fixture.member, ProjectResource.PROJECT, fixture.b.project.id),
		);
		const missing = await rejection(policy.assertCanAccess(fixture.member, ProjectResource.PROJECT, uuidv7()));
		const malformed = await rejection(policy.assertCanAccess(fixture.member, ProjectResource.PROJECT, 'abc'));

		expect(forbidden).toBeInstanceOf(NotFoundException);
		expect(missing).toBeInstanceOf(NotFoundException);
		expect(malformed).toBeInstanceOf(NotFoundException);
		expect(forbidden).toEqual(missing);
		expect(malformed).toEqual(missing);
	});

	it('não recebe aviso de pendência de B', async () => {
		expect(await policy.canReceivePendingActionNotice(fixture.member.id, fixture.b.pendingAction.id)).toBe(false);
		expect(await policy.canReceivePendingActionNotice(fixture.member.id, fixture.a.pendingAction.id)).toBe(true);

		const notification = await saveNotification(dataSource, fixture.b.pendingAction, fixture.member);
		expect(await policy.canDeliverNotification(notification.id)).toBe(false);
	});
});

describe('AccessPolicy — gerente e diretor', () => {
	it.each(['manager', 'director'] as const)('%s vê todos os projetos ativos', async (key) => {
		const ids = await visibleProjectIds(fixture[key]);

		expect(ids.toSorted()).toEqual([fixture.a.project.id, fixture.b.project.id, fixture.c.project.id].toSorted());
	});

	it.each(['manager', 'director'] as const)('%s conta todos os PRs de projetos ativos', async (key) => {
		const total = fixture.a.pullRequests.length + fixture.b.pullRequests.length + fixture.c.pullRequests.length;

		expect(await scopedPullRequests(fixture[key]).getCount()).toBe(total);
	});

	it.each(['manager', 'director'] as const)('%s acessa qualquer recurso de B sem vínculo', async (key) => {
		for (const [resource, id] of resources(fixture.b)) {
			expect(await policy.canAccess(fixture[key], resource, id)).toBe(true);
		}
		expect(await policy.canReceivePendingActionNotice(fixture[key].id, fixture.b.pendingAction.id)).toBe(true);
	});

	it('gestor também recebe 404 para projeto inexistente', async () => {
		await expect(
			policy.assertCanAccess(fixture.director, ProjectResource.PROJECT, uuidv7()),
		).rejects.toBeInstanceOf(NotFoundException);
	});
});

describe('AccessPolicy — revogação', () => {
	it('encerrar o vínculo corta consultas e avisos pendentes na hora', async () => {
		const user = toAuthenticated(await saveUser(dataSource, UserRole.MEMBER));
		const membership = await saveMembership(dataSource, fixture.b.project, user);
		const notification = await saveNotification(dataSource, fixture.b.pendingAction, user);

		expect(await policy.canAccess(user, ProjectResource.PROJECT, fixture.b.project.id)).toBe(true);
		expect(await visibleProjectIds(user)).toEqual([fixture.b.project.id]);
		expect(await policy.canDeliverNotification(notification.id)).toBe(true);

		await endMembership(dataSource, membership);

		expect(await policy.canAccess(user, ProjectResource.PROJECT, fixture.b.project.id)).toBe(false);
		expect(await visibleProjectIds(user)).toEqual([]);
		expect(await scopedPullRequests(user).getCount()).toBe(0);
		expect(await policy.canReceivePendingActionNotice(user.id, fixture.b.pendingAction.id)).toBe(false);
		expect(await policy.canDeliverNotification(notification.id)).toBe(false);
	});

	it('usuário inativo não vê nada nem recebe avisos, mesmo com vínculo ativo', async () => {
		const inactive = fixture.inactiveMember;
		const notification = await saveNotification(dataSource, fixture.a.pendingAction, inactive);

		expect(await visibleProjectIds(inactive)).toEqual([]);
		expect(await policy.visibleProjects(inactive).getCount()).toBe(0);
		expect(await policy.canAccess(inactive, ProjectResource.PROJECT, fixture.a.project.id)).toBe(false);
		expect(await policy.canReceivePendingActionNotice(inactive.id, fixture.a.pendingAction.id)).toBe(false);
		expect(await policy.canDeliverNotification(notification.id)).toBe(false);
	});

	it('inativar o usuário corta o acesso na hora, mesmo com a sessão ainda dizendo ativo', async () => {
		const manager = toAuthenticated(await saveUser(dataSource, UserRole.DEVELOPMENT_MANAGER));
		const notification = await saveNotification(dataSource, fixture.b.pendingAction, manager);
		expect(await policy.canDeliverNotification(notification.id)).toBe(true);

		await dataSource.getRepository(User).update({ id: manager.id }, { status: UserStatus.INACTIVE });

		expect(manager.status).toBe(UserStatus.ACTIVE);
		expect(await policy.canAccess(manager, ProjectResource.PROJECT, fixture.b.project.id)).toBe(false);
		expect(await scopedPullRequests(manager).getCount()).toBe(0);
		expect(await policy.canDeliverNotification(notification.id)).toBe(false);
	});

	it('rebaixar gestor a assessor tira a visão global na hora', async () => {
		const user = toAuthenticated(await saveUser(dataSource, UserRole.PROJECT_DIRECTOR));
		expect(await policy.canAccess(user, ProjectResource.PROJECT, fixture.b.project.id)).toBe(true);

		await dataSource.getRepository(User).update({ id: user.id }, { role: UserRole.MEMBER });

		expect(await policy.canAccess(user, ProjectResource.PROJECT, fixture.b.project.id)).toBe(false);
	});

	it('nega aviso para notificação ou pendência inexistente', async () => {
		expect(await policy.canDeliverNotification(uuidv7())).toBe(false);
		expect(await policy.canDeliverNotification('abc')).toBe(false);
		expect(await policy.canReceivePendingActionNotice(fixture.member.id, uuidv7())).toBe(false);
		expect(await policy.canReceivePendingActionNotice('abc', fixture.a.pendingAction.id)).toBe(false);
	});
});
