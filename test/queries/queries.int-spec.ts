import request from 'supertest';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { Project } from '@/projects/entities/project.entity.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { User } from '@/users/entities/user.entity.js';
import { seedAccessFixture, type AccessFixture } from '@test/auth/access-fixtures.js';
import { asTelegramUser, startApp, SERVICE_TOKEN, type AppUnderTest } from '@test/app-under-test.js';

const MEMBER_TELEGRAM = '1001';
const MANAGER_TELEGRAM = '1002';
const DAY_MS = 24 * 60 * 60 * 1000;

let subject: AppUnderTest;
let fixture: AccessFixture;

function get(path: string, telegramUserId: string) {
	return request(subject.app.getHttpServer()).get(`/api${path}`).set(asTelegramUser(telegramUserId));
}

beforeAll(async () => {
	subject = await startApp();
	const { dataSource } = subject;
	fixture = await seedAccessFixture(dataSource);
	await dataSource.getRepository(User).update({ id: fixture.member.id }, { telegramUserId: MEMBER_TELEGRAM });
	await dataSource.getRepository(User).update({ id: fixture.manager.id }, { telegramUserId: MANAGER_TELEGRAM });
	await dataSource
		.getRepository(PendingAction)
		.update(
			{ id: fixture.a.pendingAction.id },
			{ responsibleUserId: fixture.member.id, pendingSince: new Date(Date.now() - 14 * DAY_MS) },
		);
	await dataSource.getRepository(PendingAction).save(
		dataSource.getRepository(PendingAction).create({
			pullRequestId: fixture.c.pullRequests[0].id,
			responsibleKind: ResponsibleKind.USER,
			responsibleGithubId: '20',
			responsibleUserId: fixture.member.id,
			type: PendingActionType.FAILING_CHECKS,
			cycle: 1,
			pendingSince: new Date(),
			dedupKey: 'pendencia-recente',
		}),
	);
	await dataSource
		.getRepository(PullRequest)
		.update({ id: fixture.a.pullRequests[2].id }, { state: PullRequestState.MERGED });
});

afterAll(async () => {
	await subject.close();
});

describe('autenticação do n8n', () => {
	it('recusa token de serviço errado', async () => {
		await request(subject.app.getHttpServer())
			.get('/api/projects')
			.set({ authorization: 'Bearer errado', 'x-telegram-user-id': MEMBER_TELEGRAM })
			.expect(401);
	});

	it('recusa Telegram sem vínculo', async () => {
		await get('/projects', '999').expect(401);
	});

	it('recusa token sem Telegram', async () => {
		await request(subject.app.getHttpServer())
			.get('/api/projects')
			.set({ authorization: `Bearer ${SERVICE_TOKEN}` })
			.expect(401);
	});

	it('recusa request sem autenticação', async () => {
		await request(subject.app.getHttpServer()).get('/api/projects').expect(401);
	});
});

describe('GET /projects', () => {
	it('lista só os projetos ativos com vínculo ativo, em ordem estável', async () => {
		const response = await get('/projects', MEMBER_TELEGRAM).expect(200);

		expect(response.body).toMatchObject({ page: 1, perPage: 20, total: 2 });
		expect(response.body.data.map(({ id }: { id: string }) => id)).toEqual([
			fixture.a.project.id,
			fixture.c.project.id,
		]);
	});

	it('gestão vê os projetos de todos', async () => {
		const response = await get('/projects', MANAGER_TELEGRAM).expect(200);
		const ids: string[] = response.body.data.map(({ id }: { id: string }) => id);

		expect(ids).toEqual(expect.arrayContaining([fixture.a.project.id, fixture.b.project.id, fixture.c.project.id]));
		expect(response.body.total).toBe(ids.length);
	});

	it('limita perPage a 100 e valida page', async () => {
		const response = await get('/projects?perPage=1000', MANAGER_TELEGRAM).expect(200);

		expect(response.body.perPage).toBe(100);
		await get('/projects?page=0', MANAGER_TELEGRAM).expect(400);
	});
});

describe('GET /projects/:id/pull-requests', () => {
	it('lista os PRs abertos com as pendências e esconde o título por padrão', async () => {
		const response = await get(
			`/projects/${fixture.a.project.id}/pull-requests?sort=number&direction=asc`,
			MEMBER_TELEGRAM,
		).expect(200);

		expect(response.body.total).toBe(2);
		expect(response.body.data.map(({ number }: { number: number }) => number)).toEqual(
			fixture.a.pullRequests.slice(0, 2).map(({ number }) => number),
		);
		expect(response.body.data[0]).toMatchObject({
			title: null,
			url: `https://github.com/${fixture.a.repository.fullName}/pull/${fixture.a.pullRequests[0].number}`,
			pendingActions: [{ id: fixture.a.pendingAction.id, type: PendingActionType.REVIEW }],
		});
	});

	it('mostra o título quando o projeto permite', async () => {
		await subject.dataSource.getRepository(Project).update({ id: fixture.a.project.id }, { exposePrTitle: true });

		const response = await get(
			`/projects/${fixture.a.project.id}/pull-requests?pendingType=REVIEW`,
			MEMBER_TELEGRAM,
		).expect(200);

		expect(response.body.total).toBe(1);
		expect(response.body.data[0].title).toBe('PR do projeto A');
		await subject.dataSource.getRepository(Project).update({ id: fixture.a.project.id }, { exposePrTitle: false });
	});

	it('filtra por estado e autor', async () => {
		const merged = await get(
			`/projects/${fixture.a.project.id}/pull-requests?state=MERGED`,
			MEMBER_TELEGRAM,
		).expect(200);
		const other = await get(
			`/projects/${fixture.a.project.id}/pull-requests?author=outra-pessoa`,
			MEMBER_TELEGRAM,
		).expect(200);

		expect(merged.body.data.map(({ id }: { id: string }) => id)).toEqual([fixture.a.pullRequests[2].id]);
		expect(other.body.total).toBe(0);
	});

	it('recusa ordenação fora da lista permitida', async () => {
		await get(`/projects/${fixture.a.project.id}/pull-requests?sort=title`, MEMBER_TELEGRAM).expect(400);
	});

	it('responde 404 para projeto sem vínculo', async () => {
		await get(`/projects/${fixture.b.project.id}/pull-requests`, MEMBER_TELEGRAM).expect(404);
	});
});

describe('GET /pull-requests/:id', () => {
	it('mostra o PR do projeto da pessoa e esconde os demais', async () => {
		const response = await get(`/pull-requests/${fixture.a.pullRequests[0].id}`, MEMBER_TELEGRAM).expect(200);

		expect(response.body.repository).toBe(fixture.a.repository.fullName);
		await get(`/pull-requests/${fixture.b.pullRequests[0].id}`, MEMBER_TELEGRAM).expect(404);
	});

	it('responde igual para PR proibido e PR inexistente', async () => {
		const forbidden = await get(`/pull-requests/${fixture.b.pullRequests[0].id}`, MEMBER_TELEGRAM).expect(404);
		const missing = await get('/pull-requests/00000000-0000-7000-8000-000000000000', MEMBER_TELEGRAM).expect(404);

		expect(forbidden.body).toEqual(missing.body);
	});

	it('não conta pendência de projeto sem vínculo', async () => {
		const response = await get('/me/pending-actions', MANAGER_TELEGRAM).expect(200);

		expect(response.body).toMatchObject({ total: 0, data: [] });
	});
});

describe('GET /me/pending-actions', () => {
	it('lista as pendências da pessoa, mais antigas primeiro', async () => {
		const response = await get('/me/pending-actions', MEMBER_TELEGRAM).expect(200);

		expect(response.body.total).toBe(2);
		expect(response.body.data.map(({ type }: { type: string }) => type)).toEqual([
			PendingActionType.REVIEW,
			PendingActionType.FAILING_CHECKS,
		]);
		expect(response.body.data[0].project).toMatchObject({ id: fixture.a.project.id });
	});
});

describe('GET /management/overdue-pending-actions', () => {
	it('é só da gestão', async () => {
		await get('/management/overdue-pending-actions', MEMBER_TELEGRAM).expect(403);
	});

	it('lista só o que passou do SLA em horário comercial', async () => {
		const response = await get('/management/overdue-pending-actions', MANAGER_TELEGRAM).expect(200);

		expect(response.body.data.map(({ id }: { id: string }) => id)).toEqual([fixture.a.pendingAction.id]);
		expect(response.body.data[0]).toMatchObject({
			responsibleUserId: fixture.member.id,
			responsibleName: expect.any(String),
		});
	});

	it('filtra por projeto', async () => {
		const response = await get(
			`/management/overdue-pending-actions?projectId=${fixture.c.project.id}`,
			MANAGER_TELEGRAM,
		).expect(200);

		expect(response.body.total).toBe(0);
	});
});
