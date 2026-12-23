import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import type { DataSource, Repository as TypeOrmRepository } from 'typeorm';
import { configureApp } from '@/app.setup.js';
import { AuthModule } from '@/auth/auth.module.js';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { pullRequestDetailsStub } from '@/github/testing/pull-request-details-stub.js';
import { GITHUB_READ_PORT, type GithubPullRequest, type GithubReadPort } from '@/github/github-read.port.js';
import { GithubError, GithubErrorKind } from '@/github/github.error.js';
import { LoggerModule } from '@/logger/logger.module.js';
import { Project } from '@/projects/entities/project.entity.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { Queue } from '@/queues/queue.enum.js';
import { QueuesModule } from '@/queues/queues.module.js';
import { RateLimitModule } from '@/rate-limit/rate-limit.module.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { GithubEventJob } from '@/webhooks/enums/github-event-job.enum.js';
import { WebhookEventStatus } from '@/webhooks/enums/webhook-event-status.enum.js';
import { GithubEventProcessingService } from '@/webhooks/github-event-processing.service.js';
import { signGithubPayload } from '@/webhooks/github-signature.js';
import { WebhooksModule } from '@/webhooks/webhooks.module.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const ROUTE = '/webhooks/github';
const SECRET = process.env.GITHUB_WEBHOOK_SECRET ?? '';
const INSTALLATION_ID = 1;
const GITHUB_REPOSITORY_ID = 99;
const HEAD_SHA = 'a'.repeat(40);
const OLDER = new Date('2026-12-20T10:00:00Z');
const NEWER = new Date('2026-12-20T11:00:00Z');

const add = vi.fn<(name: string, data: unknown, options: unknown) => Promise<void>>();
const getPullRequest = vi.fn<GithubReadPort['getPullRequest']>();

let dataSource: DataSource;
let app: NestExpressApplication;
let repository: Repository;

function pullRequestPayload(overrides: Record<string, unknown> = {}) {
	return {
		action: 'synchronize',
		installation: { id: INSTALLATION_ID },
		repository: { id: GITHUB_REPOSITORY_ID },
		pull_request: { number: 7, title: 'conteúdo que não é gravado', head: { sha: HEAD_SHA } },
		...overrides,
	};
}

interface DeliveryOptions {
	deliveryId?: string;
	event?: string;
	secret?: string;
	signature?: string | null;
}

function deliver(payload: unknown, options: DeliveryOptions = {}): request.Test {
	const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
	const { deliveryId = randomUUID(), event = 'pull_request', secret = SECRET } = options;
	const signature =
		options.signature === undefined ? signGithubPayload(Buffer.from(body), secret) : options.signature;
	const call = request(app.getHttpServer())
		.post(ROUTE)
		.set('content-type', 'application/json')
		.set('x-github-delivery', deliveryId)
		.set('x-github-event', event);
	if (signature !== null) {
		call.set('x-hub-signature-256', signature);
	}
	return call.send(body);
}

function events(): TypeOrmRepository<WebhookEvent> {
	return dataSource.getRepository(WebhookEvent);
}

function githubPull(overrides: Partial<GithubPullRequest> = {}): GithubPullRequest {
	return {
		number: 7,
		title: 'Ajusta a validação',
		state: 'open',
		draft: false,
		merged: false,
		author: { id: '10', login: 'autor' },
		headSha: HEAD_SHA,
		baseRef: 'main',
		createdAt: OLDER,
		updatedAt: OLDER,
		closedAt: null,
		mergedAt: null,
		mergeable: true,
		mergeableState: 'clean',
		...overrides,
	};
}

function saveEvent(overrides: Partial<WebhookEvent> = {}): Promise<WebhookEvent> {
	return events().save(
		events().create({
			deliveryId: randomUUID(),
			event: 'pull_request',
			action: 'synchronize',
			repositoryId: repository.id,
			pullRequestNumber: 7,
			headSha: HEAD_SHA,
			status: WebhookEventStatus.RECEIVED,
			...overrides,
		}),
	);
}

function savePullRequest(number: number, state: PullRequestState): Promise<PullRequest> {
	const pullRequests = dataSource.getRepository(PullRequest);
	return pullRequests.save(
		pullRequests.create({
			repositoryId: repository.id,
			number,
			title: `PR ${number}`,
			authorGithubUserId: '10',
			authorLogin: 'autor',
			state,
			headSha: HEAD_SHA,
			openedAt: OLDER,
			lastSyncedAt: OLDER,
		}),
	);
}

function processEvent(event: WebhookEvent, isLastAttempt = false): Promise<void> {
	return app
		.get(GithubEventProcessingService, { strict: false })
		.process(event.id, { correlationId: event.deliveryId, isLastAttempt });
}

async function statusOf(event: WebhookEvent): Promise<WebhookEventStatus> {
	return (await events().findOneByOrFail({ id: event.id })).status;
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	const moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			EventEmitterModule.forRoot(),
			LoggerModule,
			TypeOrmModule.forRoot(createDataSourceOptions(testDatabaseEnv(loadTestEnv()))),
			AuthModule,
			QueuesModule.forRoot(),
			RateLimitModule,
			WebhooksModule,
		],
	})
		.overrideProvider(GITHUB_READ_PORT)
		.useValue({ getPullRequest, ...pullRequestDetailsStub() })
		.overrideProvider(getQueueToken(Queue.GITHUB_EVENTS))
		.useValue({ add })
		.compile();
	app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
	configureApp(app);
	await app.init();
});

beforeEach(async () => {
	add.mockReset().mockResolvedValue(undefined);
	getPullRequest.mockReset();
	await dataSource.query(`TRUNCATE "webhook_events", "pull_requests", "repositories", "projects" CASCADE`);
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: 'Projeto' }));
	repository = await dataSource.getRepository(Repository).save(
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: String(GITHUB_REPOSITORY_ID),
			installationId: String(INSTALLATION_ID),
			fullName: 'acme/repo',
		}),
	);
});

afterEach(() => {
	vi.restoreAllMocks();
});

afterAll(async () => {
	await app.close();
	await dataSource.destroy();
});

describe('POST /webhooks/github', () => {
	it('registra a entrega válida, enfileira só o ID e responde 202 sem usuário', async () => {
		const deliveryId = randomUUID();

		await deliver(pullRequestPayload(), { deliveryId }).expect(202);

		const stored = await events().findOneByOrFail({ deliveryId });
		expect(stored).toMatchObject({
			event: 'pull_request',
			action: 'synchronize',
			repositoryId: repository.id,
			pullRequestNumber: 7,
			headSha: HEAD_SHA,
			status: WebhookEventStatus.RECEIVED,
		});
		expect(add).toHaveBeenCalledExactlyOnceWith(
			GithubEventJob.PROCESS,
			{ webhookEventId: stored.id, correlationId: deliveryId },
			{ jobId: `github-event-${deliveryId}` },
		);
	});

	it('confere a assinatura sobre os bytes originais do corpo', async () => {
		const body = JSON.stringify(pullRequestPayload(), null, 4);

		await deliver(body).expect(202);
		await deliver(body, {
			signature: signGithubPayload(Buffer.from(JSON.stringify(JSON.parse(body))), SECRET),
		}).expect(401);
	});

	it.each<[string, DeliveryOptions]>([
		['ausente', { signature: null }],
		['fora do formato', { signature: 'sha256=abc' }],
		['que não bate', { signature: `sha256=${'0'.repeat(64)}` }],
		['feita com outro segredo', { secret: 'outro-segredo-qualquer' }],
	])('recusa assinatura %s com 401, sem registro nem job', async (_, options) => {
		await deliver(pullRequestPayload(), options).expect(401);

		expect(await events().count()).toBe(0);
		expect(add).not.toHaveBeenCalled();
	});

	it('processa uma vez só a entrega repetida, mesmo em paralelo', async () => {
		const deliveryId = randomUUID();

		await Promise.all([
			deliver(pullRequestPayload(), { deliveryId }).expect(202),
			deliver(pullRequestPayload(), { deliveryId }).expect(202),
		]);
		await deliver(pullRequestPayload(), { deliveryId }).expect(202);

		expect(await events().count()).toBe(1);
		expect(add).toHaveBeenCalledOnce();
	});

	it.each<[string, Record<string, unknown>, string]>([
		['evento não suportado', {}, 'issues'],
		['outra instalação', { installation: { id: 2 } }, 'pull_request'],
		['repositório não cadastrado', { repository: { id: 100 } }, 'pull_request'],
	])('registra como ignorado e não enfileira: %s', async (_, overrides, event) => {
		await deliver(pullRequestPayload(overrides), { event }).expect(202);

		expect(await events().find()).toEqual([expect.objectContaining({ status: WebhookEventStatus.IGNORED })]);
		expect(add).not.toHaveBeenCalled();
	});

	it('responde 500 e não enfileira quando o banco falha, para o GitHub reenviar', async () => {
		const failing = app.get<TypeOrmRepository<WebhookEvent>>(getRepositoryToken(WebhookEvent), { strict: false });
		vi.spyOn(failing, 'createQueryBuilder').mockImplementationOnce(() => {
			throw new Error('banco fora do ar');
		});

		await deliver(pullRequestPayload()).expect(500);

		expect(await events().count()).toBe(0);
		expect(add).not.toHaveBeenCalled();
	});

	it('responde 202 e mantém a entrega RECEIVED quando só a fila falha', async () => {
		add.mockRejectedValue(new Error('redis fora do ar'));

		await deliver(pullRequestPayload()).expect(202);

		expect(await events().countBy({ status: WebhookEventStatus.RECEIVED })).toBe(1);
	});

	it('recusa corpo acima do limite', async () => {
		await deliver(pullRequestPayload({ extra: 'x'.repeat(1024 * 1024) })).expect(413);

		expect(await events().count()).toBe(0);
	});

	it('responde 400 a JSON inválido com assinatura correta', async () => {
		await deliver('{"action":').expect(400);

		expect(await events().count()).toBe(0);
	});
});

describe('Processamento da entrega', () => {
	it('grava o estado atual do PR e marca a entrega como processada', async () => {
		getPullRequest.mockResolvedValue(githubPull());
		const event = await saveEvent();

		await processEvent(event);

		expect(getPullRequest).toHaveBeenCalledWith({ owner: 'acme', name: 'repo' }, 7);
		const stored = await dataSource.getRepository(PullRequest).findOneByOrFail({ number: 7 });
		expect(stored).toMatchObject({ title: 'Ajusta a validação', state: PullRequestState.OPEN, headSha: HEAD_SHA });
		expect(stored.githubUpdatedAt).toEqual(OLDER);
		expect(await statusOf(event)).toBe(WebhookEventStatus.PROCESSED);
	});

	it('não regride o PR quando um dado antigo chega depois do novo', async () => {
		getPullRequest
			.mockResolvedValueOnce(
				githubPull({
					state: 'closed',
					merged: true,
					headSha: 'b'.repeat(40),
					updatedAt: NEWER,
					closedAt: NEWER,
					mergedAt: NEWER,
				}),
			)
			.mockResolvedValueOnce(githubPull());

		await processEvent(await saveEvent());
		await processEvent(await saveEvent());

		const stored = await dataSource.getRepository(PullRequest).find();
		expect(stored).toHaveLength(1);
		expect(stored[0]).toMatchObject({ state: PullRequestState.MERGED, headSha: 'b'.repeat(40) });
		expect(stored[0].githubUpdatedAt).toEqual(NEWER);
	});

	it('em evento de check, atualiza os PRs abertos com o mesmo head_sha', async () => {
		await savePullRequest(7, PullRequestState.OPEN);
		await savePullRequest(8, PullRequestState.OPEN);
		await savePullRequest(9, PullRequestState.CLOSED);
		getPullRequest.mockImplementation((_, number) => Promise.resolve(githubPull({ number })));

		await processEvent(await saveEvent({ event: 'check_run', pullRequestNumber: null }));

		expect(getPullRequest.mock.calls.map(([, number]) => number)).toEqual([7, 8]);
	});

	it('não processa de novo uma entrega já terminada', async () => {
		await processEvent(await saveEvent({ status: WebhookEventStatus.PROCESSED }));

		expect(getPullRequest).not.toHaveBeenCalled();
	});

	it('só marca FAILED na última tentativa', async () => {
		getPullRequest.mockRejectedValue(new Error('GitHub fora do ar'));
		const event = await saveEvent();

		await expect(processEvent(event)).rejects.toThrow('GitHub fora do ar');
		expect(await statusOf(event)).toBe(WebhookEventStatus.RECEIVED);

		await expect(processEvent(event, true)).rejects.toThrow('GitHub fora do ar');
		expect(await statusOf(event)).toBe(WebhookEventStatus.FAILED);
	});

	it('não marca FAILED quando o job vai ser adiado por rate limit', async () => {
		getPullRequest.mockRejectedValue(
			new GithubError({
				kind: GithubErrorKind.RATE_LIMITED,
				route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}',
				status: 429,
				retryAfterSeconds: 60,
			}),
		);
		const event = await saveEvent();

		await expect(processEvent(event, true)).rejects.toBeInstanceOf(GithubError);
		expect(await statusOf(event)).toBe(WebhookEventStatus.RECEIVED);
	});
});
