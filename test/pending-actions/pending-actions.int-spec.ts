import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { GITHUB_READ_PORT, type GithubPullRequest, type GithubReadPort } from '@/github/github-read.port.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { PENDING_ACTION_EVENTS, PendingActionEvent } from '@/pending-actions/events/pending-action.events.js';
import { PendingActionsService } from '@/pending-actions/pending-actions.service.js';
import type { PullRequestFacts } from '@/pending-actions/rules/pull-request-facts.js';
import { Project } from '@/projects/entities/project.entity.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { PullRequestRefreshService } from '@/pull-requests/pull-request-refresh.service.js';
import { PullRequestsModule } from '@/pull-requests/pull-requests.module.js';
import { Queue } from '@/queues/queue.enum.js';
import { QueuesModule } from '@/queues/queues.module.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const AUTHOR = '10';
const REVIEWER = '20';
const HEAD = 'b'.repeat(40);
const OPENED_AT = new Date('2026-12-01T10:00:00Z');

const github = {
	getPullRequest: vi.fn<GithubReadPort['getPullRequest']>(),
	listReviews: vi.fn<GithubReadPort['listReviews']>(),
	listRequestedReviewers: vi.fn<GithubReadPort['listRequestedReviewers']>(),
	getCommitChecks: vi.fn<GithubReadPort['getCommitChecks']>(),
	getBranchRules: vi.fn<GithubReadPort['getBranchRules']>(),
};

let dataSource: DataSource;
let moduleRef: TestingModule;
let service: PendingActionsService;
let refresher: PullRequestRefreshService;
let repository: Repository;
let received: { name: string; pendingActionId: string; committed: boolean }[];

function pull(overrides: Partial<GithubPullRequest> = {}): GithubPullRequest {
	return {
		number: 7,
		title: 'PR 7',
		state: 'open',
		draft: false,
		merged: false,
		author: { id: AUTHOR, login: 'autor' },
		headSha: HEAD,
		baseRef: 'main',
		createdAt: OPENED_AT,
		updatedAt: new Date(),
		closedAt: null,
		mergedAt: null,
		mergeable: true,
		mergeableState: 'clean',
		...overrides,
	};
}

function facts(overrides: Partial<PullRequestFacts> = {}): PullRequestFacts {
	return {
		state: PullRequestState.OPEN,
		draft: false,
		authorGithubId: AUTHOR,
		headSha: HEAD,
		mergeable: true,
		mergeableState: 'clean',
		requestedUserIds: [],
		requestedTeamIds: [],
		reviews: [],
		checks: [],
		requiredChecks: [],
		branchRules: null,
		requiredApprovals: 1,
		mergeOwnerGithubId: null,
		...overrides,
	};
}

function pendingActions(): Promise<PendingAction[]> {
	return dataSource.getRepository(PendingAction).find({ order: { createdAt: 'ASC', cycle: 'ASC' } });
}

async function savePullRequest(): Promise<PullRequest> {
	return dataSource.getRepository(PullRequest).save(
		dataSource.getRepository(PullRequest).create({
			repositoryId: repository.id,
			number: 7,
			title: 'PR 7',
			authorGithubUserId: AUTHOR,
			authorLogin: 'autor',
			state: PullRequestState.OPEN,
			headSha: HEAD,
			openedAt: OPENED_AT,
			lastSyncedAt: new Date(),
		}),
	);
}

function listen(name: string): void {
	moduleRef.get(EventEmitter2).on(name, (event: PendingActionEvent) => {
		void dataSource
			.getRepository(PendingAction)
			.findOneBy({ id: event.pendingActionId })
			.then((stored) => {
				received.push({ name, pendingActionId: event.pendingActionId, committed: stored !== null });
			});
	});
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			EventEmitterModule.forRoot(),
			TypeOrmModule.forRoot(createDataSourceOptions(testDatabaseEnv(loadTestEnv()))),
			QueuesModule.forRoot(),
			PullRequestsModule,
		],
	})
		.overrideProvider(GITHUB_READ_PORT)
		.useValue(github)
		.overrideProvider(getQueueToken(Queue.PR_SYNC))
		.useValue({ add: vi.fn() })
		.compile();
	moduleRef.useLogger(false);
	await moduleRef.init();
	service = moduleRef.get(PendingActionsService, { strict: false });
	refresher = moduleRef.get(PullRequestRefreshService, { strict: false });
	listen(PENDING_ACTION_EVENTS.CREATED);
	listen(PENDING_ACTION_EVENTS.RESOLVED);
});

beforeEach(async () => {
	received = [];
	github.getPullRequest.mockReset().mockResolvedValue(pull());
	github.listReviews.mockReset().mockResolvedValue([]);
	github.listRequestedReviewers.mockReset().mockResolvedValue({ users: [], teams: [] });
	github.getCommitChecks.mockReset().mockResolvedValue({ sha: HEAD, checkRuns: [], statuses: [] });
	github.getBranchRules.mockReset().mockResolvedValue(null);
	await dataSource.query(`TRUNCATE "pending_actions", "pull_requests", "repositories", "projects", "users" CASCADE`);
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: 'Projeto' }));
	repository = await dataSource.getRepository(Repository).save(
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: '1',
			installationId: '1',
			fullName: 'acme/repo',
		}),
	);
});

afterAll(async () => {
	await moduleRef.close();
	await dataSource.destroy();
});

describe('Recálculo das pendências', () => {
	it('cria a pendência, emite o evento depois do commit e não duplica no evento repetido', async () => {
		const pullRequest = await savePullRequest();
		const requested = facts({ requestedUserIds: [REVIEWER] });

		await service.recalculate(pullRequest.id, requested);
		await service.recalculate(pullRequest.id, requested);

		const [action] = await pendingActions();
		expect(await pendingActions()).toHaveLength(1);
		expect(action).toMatchObject({
			type: PendingActionType.REVIEW,
			responsibleKind: ResponsibleKind.USER,
			responsibleGithubId: REVIEWER,
			cycle: 1,
			status: PendingActionStatus.OPEN,
			dedupKey: `REVIEW:${pullRequest.id}:user-${REVIEWER}:1`,
		});
		await vi.waitFor(() => expect(received).toHaveLength(1));
		expect(received).toEqual([
			{ name: PENDING_ACTION_EVENTS.CREATED, pendingActionId: action.id, committed: true },
		]);
	});

	it('encerra a pendência resolvida e abre um ciclo novo no próximo pedido', async () => {
		const pullRequest = await savePullRequest();

		await service.recalculate(pullRequest.id, facts({ requestedUserIds: [REVIEWER] }));
		await service.recalculate(pullRequest.id, facts());
		await service.recalculate(pullRequest.id, facts({ requestedUserIds: [REVIEWER] }));

		const actions = await pendingActions();
		expect(actions.map(({ cycle, status }) => ({ cycle, status }))).toEqual([
			{ cycle: 1, status: PendingActionStatus.RESOLVED },
			{ cycle: 2, status: PendingActionStatus.OPEN },
		]);
		expect(actions[0].resolvedAt).not.toBeNull();
		await vi.waitFor(() => expect(received).toHaveLength(3));
		expect(received.map(({ name }) => name)).toEqual([
			PENDING_ACTION_EVENTS.CREATED,
			PENDING_ACTION_EVENTS.RESOLVED,
			PENDING_ACTION_EVENTS.CREATED,
		]);
	});

	it('não duplica a pendência quando dois workers recalculam ao mesmo tempo', async () => {
		const pullRequest = await savePullRequest();
		const requested = facts({ requestedUserIds: [REVIEWER], mergeable: false });

		await Promise.all(Array.from({ length: 5 }, () => service.recalculate(pullRequest.id, requested)));

		expect((await pendingActions()).map(({ type }) => type).toSorted()).toEqual([
			PendingActionType.CONFLICT,
			PendingActionType.REVIEW,
		]);
		await vi.waitFor(() => expect(received).toHaveLength(2));
	});

	it('mantém o conflito aberto enquanto o mergeable volta desconhecido', async () => {
		const pullRequest = await savePullRequest();

		await service.recalculate(pullRequest.id, facts({ mergeable: false }));
		await service.recalculate(pullRequest.id, facts({ mergeable: null }));

		expect((await pendingActions()).map(({ status }) => status)).toEqual([PendingActionStatus.OPEN]);
	});

	it('não grava nada se a transação falhar', async () => {
		const pullRequest = await savePullRequest();
		await dataSource.getRepository(PullRequest).delete({ id: pullRequest.id });

		await expect(service.recalculate(pullRequest.id, facts({ requestedUserIds: [REVIEWER] }))).rejects.toThrow();

		expect(await pendingActions()).toEqual([]);
		expect(received).toEqual([]);
	});
});

describe('Refresh do PR', () => {
	it('liga a pendência ao usuário cadastrado e conta o prazo da correção a partir da review', async () => {
		const author = await dataSource.getRepository(User).save(
			dataSource.getRepository(User).create({
				name: 'Autor',
				role: UserRole.MEMBER,
				githubUserId: AUTHOR,
				githubLogin: 'autor',
			}),
		);
		const submittedAt = new Date('2026-12-20T10:00:00Z');
		github.listReviews.mockResolvedValue([
			{
				id: '1',
				reviewer: { id: REVIEWER, login: 'revisora' },
				state: 'CHANGES_REQUESTED',
				commitId: HEAD,
				submittedAt,
			},
		]);

		await refresher.refresh(repository, 7);

		const [action] = await pendingActions();
		expect(action).toMatchObject({
			type: PendingActionType.CHANGES,
			responsibleUserId: author.id,
			pendingSince: submittedAt,
		});
		expect(action.pendingSince).not.toEqual(OPENED_AT);
	});

	it('registra a review pedida a um time sem atribuir a uma pessoa', async () => {
		github.listRequestedReviewers.mockResolvedValue({ users: [], teams: [{ id: '77', slug: 'backend' }] });

		await refresher.refresh(repository, 7);

		expect(await pendingActions()).toMatchObject([
			{ type: PendingActionType.REVIEW, responsibleKind: ResponsibleKind.TEAM, responsibleUserId: null },
		]);
	});

	it('encerra as pendências quando o PR é mergeado, sem consultar reviews e checks', async () => {
		github.getPullRequest.mockResolvedValueOnce(pull({ mergeable: false }));
		await refresher.refresh(repository, 7);
		github.listReviews.mockClear();
		github.getPullRequest.mockResolvedValueOnce(
			pull({ state: 'closed', merged: true, mergedAt: new Date(), closedAt: new Date() }),
		);

		await refresher.refresh(repository, 7);

		expect((await pendingActions()).map(({ status }) => status)).toEqual([PendingActionStatus.RESOLVED]);
		expect(github.listReviews).not.toHaveBeenCalled();
	});

	it('não recalcula com dados mais antigos que os gravados', async () => {
		github.getPullRequest.mockResolvedValueOnce(pull({ updatedAt: new Date('2026-12-21T10:00:00Z') }));
		await refresher.refresh(repository, 7);
		github.getPullRequest.mockResolvedValueOnce(
			pull({ mergeable: false, updatedAt: new Date('2026-12-20T10:00:00Z') }),
		);

		await refresher.refresh(repository, 7);

		expect(await pendingActions()).toEqual([]);
	});
});
