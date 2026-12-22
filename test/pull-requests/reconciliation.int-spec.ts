import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { GITHUB_READ_PORT, type GithubPullRequest, type GithubReadPort } from '@/github/github-read.port.js';
import { pullRequestDetailsStub } from '@/github/testing/pull-request-details-stub.js';
import { GithubError, GithubErrorKind } from '@/github/github.error.js';
import { Project } from '@/projects/entities/project.entity.js';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PrSyncJob } from '@/pull-requests/enums/pr-sync-job.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import {
	IncompleteReconciliationError,
	PullRequestReconciliationService,
} from '@/pull-requests/pull-request-reconciliation.service.js';
import { MAX_MERGEABLE_CHECKS } from '@/pull-requests/pull-request-refresh.service.js';
import { PullRequestsModule } from '@/pull-requests/pull-requests.module.js';
import { Queue } from '@/queues/queue.enum.js';
import { QueuesModule } from '@/queues/queues.module.js';
import { pullRequestLockKey, ResourceLock } from '@/queues/resource-lock.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const context = { correlationId: 'teste', isLastAttempt: false };
const UPDATED_AT = new Date('2026-12-20T10:00:00Z');

const add = vi.fn<(name: string, data: unknown, options: unknown) => Promise<void>>();
const github = {
	listOpenPullRequests: vi.fn<GithubReadPort['listOpenPullRequests']>(),
	getPullRequest: vi.fn<GithubReadPort['getPullRequest']>(),
	lastRateLimit: vi.fn<GithubReadPort['lastRateLimit']>(),
	...pullRequestDetailsStub(),
};

let dataSource: DataSource;
let moduleRef: TestingModule;
let service: PullRequestReconciliationService;
let sequence = 0;

function pull(number: number, overrides: Partial<GithubPullRequest> = {}): GithubPullRequest {
	return {
		number,
		title: `PR ${number}`,
		state: 'open',
		draft: false,
		merged: false,
		author: { id: '10', login: 'autor' },
		headSha: 'a'.repeat(40),
		baseRef: 'main',
		createdAt: UPDATED_AT,
		updatedAt: UPDATED_AT,
		closedAt: null,
		mergedAt: null,
		mergeable: true,
		mergeableState: 'clean',
		...overrides,
	};
}

function githubHas(open: GithubPullRequest[], closed: GithubPullRequest[] = []): void {
	const all = new Map([...open, ...closed].map((item) => [item.number, item]));
	github.listOpenPullRequests.mockResolvedValue(open);
	github.getPullRequest.mockImplementation((_, number) => {
		const found = all.get(number);
		return found === undefined ? Promise.reject(new Error(`sem PR ${number}`)) : Promise.resolve(found);
	});
}

async function saveRepository(status = ProjectStatus.ACTIVE): Promise<Repository> {
	sequence += 1;
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: `Projeto ${sequence}`, status }));
	return dataSource.getRepository(Repository).save(
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: String(sequence),
			installationId: '1',
			fullName: `acme/repo-${sequence}`,
		}),
	);
}

function storedRepository(id: string): Promise<Repository> {
	return dataSource.getRepository(Repository).findOneByOrFail({ id });
}

async function storedPulls(): Promise<Omit<PullRequest, 'lastSyncedAt' | 'updatedAt'>[]> {
	const rows = await dataSource.getRepository(PullRequest).find({ order: { number: 'ASC' } });
	return rows.map(({ lastSyncedAt: _lastSyncedAt, updatedAt: _updatedAt, ...facts }) => facts);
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
		.useValue({ add })
		.compile();
	moduleRef.useLogger(false);
	await moduleRef.init();
	service = moduleRef.get(PullRequestReconciliationService, { strict: false });
});

beforeEach(async () => {
	add.mockReset().mockResolvedValue(undefined);
	github.listOpenPullRequests.mockReset();
	github.getPullRequest.mockReset();
	github.lastRateLimit.mockReset().mockReturnValue(null);
	await dataSource.query(`TRUNCATE "pull_requests", "repositories", "projects" CASCADE`);
});

afterAll(async () => {
	await moduleRef.close();
	await dataSource.destroy();
});

describe('Reconciliação do repositório', () => {
	it('grava os PRs abertos e não muda nada na segunda execução', async () => {
		const repository = await saveRepository();
		githubHas(Array.from({ length: 12 }, (_, index) => pull(index + 1)));

		await service.reconcileRepository(repository.id, context);
		const first = await storedPulls();
		await service.reconcileRepository(repository.id, context);

		expect(first).toHaveLength(12);
		expect(await storedPulls()).toEqual(first);
		const stored = await storedRepository(repository.id);
		expect(stored.lastSyncedAt).toBeInstanceOf(Date);
		expect(stored.staleSince).toBeNull();
	});

	it('só fecha o PR ausente da lista depois de confirmar no GitHub', async () => {
		const repository = await saveRepository();
		githubHas([pull(1), pull(2), pull(3)]);
		await service.reconcileRepository(repository.id, context);

		githubHas(
			[pull(1), pull(3)],
			[pull(2, { state: 'closed', merged: true, closedAt: UPDATED_AT, mergedAt: UPDATED_AT })],
		);
		github.listOpenPullRequests.mockResolvedValue([pull(1)]);
		await service.reconcileRepository(repository.id, context);

		expect((await storedPulls()).map(({ number, state }) => [number, state])).toEqual([
			[1, PullRequestState.OPEN],
			[2, PullRequestState.MERGED],
			[3, PullRequestState.OPEN],
		]);
	});

	it('falha na listagem não fecha nada, marca como stale e o sucesso seguinte limpa', async () => {
		const repository = await saveRepository();
		githubHas([pull(1), pull(2)]);
		await service.reconcileRepository(repository.id, context);
		const before = await storedPulls();

		github.listOpenPullRequests.mockRejectedValue(new Error('caiu na página 2'));
		await expect(service.reconcileRepository(repository.id, context)).rejects.toThrow('caiu na página 2');
		const { staleSince } = await storedRepository(repository.id);
		await expect(service.reconcileRepository(repository.id, context)).rejects.toThrow('caiu na página 2');

		expect(await storedPulls()).toEqual(before);
		expect(staleSince).toBeInstanceOf(Date);
		expect((await storedRepository(repository.id)).staleSince).toEqual(staleSince);

		githubHas([pull(1), pull(2)]);
		await service.reconcileRepository(repository.id, context);
		expect((await storedRepository(repository.id)).staleSince).toBeNull();
	});

	it('um PR com erro não derruba os outros, mas deixa o repositório stale', async () => {
		const repository = await saveRepository();
		githubHas([pull(1), pull(3)]);
		github.listOpenPullRequests.mockResolvedValue([pull(1), pull(2), pull(3)]);

		await expect(service.reconcileRepository(repository.id, context)).rejects.toBeInstanceOf(
			IncompleteReconciliationError,
		);

		expect((await storedPulls()).map(({ number }) => number)).toEqual([1, 3]);
		expect((await storedRepository(repository.id)).staleSince).toBeInstanceOf(Date);
	});

	it('pula o PR que outro worker já está atualizando', async () => {
		const repository = await saveRepository();
		githubHas([pull(1), pull(2)]);

		await moduleRef
			.get(ResourceLock, { strict: false })
			.runExclusive(pullRequestLockKey(repository.id, 1), () =>
				service.reconcileRepository(repository.id, context),
			);

		expect((await storedPulls()).map(({ number }) => number)).toEqual([2]);
	});

	it('para no rate limit e devolve o erro que adia o job', async () => {
		const repository = await saveRepository();
		githubHas(Array.from({ length: 12 }, (_, index) => pull(index + 1)));
		const limited = new GithubError({
			kind: GithubErrorKind.RATE_LIMITED,
			route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}',
			status: 429,
			retryAfterSeconds: 120,
		});
		github.getPullRequest.mockRejectedValue(limited);

		await expect(service.reconcileRepository(repository.id, context)).rejects.toBe(limited);
		expect(github.getPullRequest).toHaveBeenCalledTimes(5);
	});

	it('preserva a reserva da cota para os webhooks', async () => {
		const repository = await saveRepository();
		githubHas([pull(1)]);
		github.lastRateLimit.mockReturnValue({
			limit: 5000,
			remaining: 499,
			resetAt: new Date(Date.now() + 600_000),
		});

		await expect(service.reconcileRepository(repository.id, context)).rejects.toMatchObject({
			kind: GithubErrorKind.RATE_LIMITED,
			retryAfterSeconds: expect.any(Number),
		});
		expect(github.listOpenPullRequests).not.toHaveBeenCalled();

		github.lastRateLimit.mockReturnValue({ limit: 5000, remaining: 499, resetAt: new Date(Date.now() - 1000) });
		await service.reconcileRepository(repository.id, context);
		expect(await storedPulls()).toHaveLength(1);
	});

	it('ignora repositório de projeto arquivado', async () => {
		const repository = await saveRepository(ProjectStatus.ARCHIVED);

		await service.reconcileRepository(repository.id, context);

		expect(github.listOpenPullRequests).not.toHaveBeenCalled();
	});
});

describe('Mergeable desconhecido', () => {
	it('grava como desconhecido e reconsulta depois, até o limite', async () => {
		const repository = await saveRepository();
		githubHas([pull(1, { mergeable: null })]);

		await service.reconcileRepository(repository.id, context);
		expect((await storedPulls())[0].mergeable).toBeNull();
		expect(add).toHaveBeenLastCalledWith(
			PrSyncJob.REFRESH_MERGEABLE,
			expect.objectContaining({ repositoryId: repository.id, number: 1, check: 1 }),
			expect.objectContaining({ delay: 15_000 }),
		);

		add.mockClear();
		await service.refreshMergeable({ repositoryId: repository.id, number: 1, check: MAX_MERGEABLE_CHECKS });
		expect(add).not.toHaveBeenCalled();
	});

	it('grava o valor quando o GitHub termina o cálculo', async () => {
		const repository = await saveRepository();
		githubHas([pull(1, { mergeable: null })]);
		await service.reconcileRepository(repository.id, context);

		add.mockClear();
		githubHas([pull(1, { mergeable: false })]);
		await service.refreshMergeable({ repositoryId: repository.id, number: 1, check: 1 });

		expect((await storedPulls())[0].mergeable).toBe(false);
		expect(add).not.toHaveBeenCalled();
	});

	it('não falha a reconciliação quando a reconsulta não entra na fila', async () => {
		const repository = await saveRepository();
		githubHas([pull(1, { mergeable: null })]);
		add.mockRejectedValue(new Error('redis fora do ar'));

		await service.reconcileRepository(repository.id, context);

		expect((await storedRepository(repository.id)).staleSince).toBeNull();
	});
});

describe('Reconciliação geral', () => {
	it('enfileira um job por repositório de projeto ativo', async () => {
		const active = [await saveRepository(), await saveRepository()];
		await saveRepository(ProjectStatus.ARCHIVED);

		await service.reconcileAll(context);

		expect(add.mock.calls.map(([name, data]) => [name, data])).toEqual(
			active.map(({ id }) => [PrSyncJob.RECONCILE_REPOSITORY, { repositoryId: id, correlationId: 'teste' }]),
		);
	});
});
