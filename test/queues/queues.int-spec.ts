import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { getQueueToken } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Queue as BullQueue } from 'bullmq';
import { Redis } from 'ioredis';
import type { DataSource } from 'typeorm';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { DeliveryOutcomeUnknownError, type NotificationSender } from '@/notifications/notification-sender.port.js';
import { NotificationsWorkerModule } from '@/notifications/notifications-worker.module.js';
import { NotificationsProducer } from '@/notifications/notifications.producer.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { Project } from '@/projects/entities/project.entity.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PrSyncJob } from '@/pull-requests/enums/pr-sync-job.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { PrSyncProducer } from '@/pull-requests/pr-sync.producer.js';
import type { JobContext } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { QueuesModule } from '@/queues/queues.module.js';
import { connectRedis, RedisUnavailableError } from '@/queues/redis.js';
import { RedisResourceLock } from '@/queues/redis-resource-lock.js';
import { pullRequestLockKey, ResourceLock, ResourceLockedError } from '@/queues/resource-lock.js';
import type { HandlerProvider } from '@/queues/worker-module.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { WebhookEventStatus } from '@/webhooks/enums/webhook-event-status.enum.js';
import type { GithubEventHandler } from '@/webhooks/github-event-handler.port.js';
import { GithubEventsWorkerModule } from '@/webhooks/github-events-worker.module.js';
import { GithubEventsProducer } from '@/webhooks/github-events.producer.js';
import { GITHUB_EVENTS_CONCURRENCY, GithubEventsProcessor } from '@/webhooks/github-events.processor.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const RETRY_POLICY = vi.hoisted(() => ({ attempts: 3, backoffDelayMs: 40 }));

vi.mock(import('@/queues/job-options.js'), async (importOriginal) => ({
	...(await importOriginal()),
	JOB_RETRY_POLICY: RETRY_POLICY,
}));

const KEY_PREFIX = `int-${randomUUID().slice(0, 8)}`;
const { attempts: ATTEMPTS, backoffDelayMs: BACKOFF_DELAY_MS } = RETRY_POLICY;
const WAIT_TIMEOUT_MS = 10_000;

process.env.QUEUES_ENABLED = 'true';
process.env.REDIS_KEY_PREFIX = KEY_PREFIX;

interface Call {
	id: string;
	context: JobContext;
	at: number;
}

let dataSource: DataSource;
let redis: Redis;
let sequence = 0;
const running: TestingModule[] = [];

function next(): number {
	sequence += 1;
	return sequence;
}

function redisConnection() {
	return {
		host: process.env.REDIS_HOST ?? '127.0.0.1',
		port: Number(process.env.REDIS_PORT ?? 6379),
		password: process.env.REDIS_PASSWORD,
		db: Number(process.env.REDIS_DB ?? 0),
	};
}

async function wipeRedis(): Promise<void> {
	let cursor = '0';
	do {
		const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${KEY_PREFIX}:*`, 'COUNT', 500);
		if (keys.length > 0) {
			await redis.del(...keys);
		}
		cursor = nextCursor;
	} while (cursor !== '0');
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = WAIT_TIMEOUT_MS): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!(await condition())) {
		if (Date.now() > deadline) {
			throw new Error('Condição não atingida a tempo');
		}
		await sleep(20);
	}
}

interface AppHandlers {
	githubEvents?: HandlerProvider<GithubEventHandler>;
	notifications?: HandlerProvider<NotificationSender>;
}

async function startApp(handlers: AppHandlers = {}): Promise<TestingModule> {
	const moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			TypeOrmModule.forRoot(createDataSourceOptions(testDatabaseEnv(loadTestEnv()))),
			QueuesModule.forRoot(),
			...(handlers.githubEvents ? [GithubEventsWorkerModule.register({ handler: handlers.githubEvents })] : []),
			...(handlers.notifications
				? [NotificationsWorkerModule.register({ handler: handlers.notifications })]
				: []),
		],
	}).compile();
	moduleRef.useLogger(false);
	running.push(moduleRef);
	await moduleRef.init();
	return moduleRef;
}

async function stopApp(moduleRef: TestingModule): Promise<void> {
	running.splice(running.indexOf(moduleRef), 1);
	await moduleRef.close();
}

function queueOf(moduleRef: TestingModule, name: Queue): BullQueue {
	return moduleRef.get<BullQueue>(getQueueToken(name), { strict: false });
}

function recordingHandler(
	behavior: (call: Call) => Promise<void> = () => Promise.resolve(),
): GithubEventHandler & { calls: Call[] } {
	const calls: Call[] = [];
	return {
		calls,
		process: async (id, context) => {
			const call = { id, context, at: Date.now() };
			calls.push(call);
			await behavior(call);
		},
	};
}

function markProcessed(id: string): Promise<unknown> {
	return dataSource.getRepository(WebhookEvent).update({ id }, { status: WebhookEventStatus.PROCESSED });
}

function saveWebhookEvent(status = WebhookEventStatus.RECEIVED): Promise<WebhookEvent> {
	const events = dataSource.getRepository(WebhookEvent);
	return events.save(events.create({ deliveryId: randomUUID(), event: 'pull_request', action: 'opened', status }));
}

async function saveNotification(status = NotificationStatus.PENDING): Promise<Notification> {
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: `Projeto ${next()}` }));
	const repository = await dataSource.getRepository(Repository).save(
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: String(next()),
			installationId: '1',
			fullName: `acme/repo-${sequence}`,
		}),
	);
	const pullRequest = await dataSource.getRepository(PullRequest).save(
		dataSource.getRepository(PullRequest).create({
			repositoryId: repository.id,
			number: next(),
			title: 'Ajusta a validação',
			authorGithubUserId: '10',
			authorLogin: 'autor',
			state: PullRequestState.OPEN,
			headSha: 'a'.repeat(40),
			openedAt: new Date(),
			lastSyncedAt: new Date(),
		}),
	);
	const pendingAction = await dataSource.getRepository(PendingAction).save(
		dataSource.getRepository(PendingAction).create({
			pullRequestId: pullRequest.id,
			responsibleKind: ResponsibleKind.USER,
			responsibleGithubId: '20',
			type: PendingActionType.REVIEW,
			cycle: 1,
			pendingSince: new Date(),
			dedupKey: `pendencia-${next()}`,
		}),
	);
	const user = await dataSource
		.getRepository(User)
		.save(dataSource.getRepository(User).create({ name: `Pessoa ${next()}`, role: UserRole.MEMBER }));
	return dataSource.getRepository(Notification).save(
		dataSource.getRepository(Notification).create({
			pendingActionId: pendingAction.id,
			recipientUserId: user.id,
			dedupKey: `aviso-${next()}`,
			status,
		}),
	);
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	redis = new Redis(redisConnection());
});

beforeEach(async () => {
	await dataSource.query(
		`TRUNCATE "webhook_events", "notifications", "pending_actions", "pull_requests", "repositories", "projects", "users" CASCADE`,
	);
	await wipeRedis();
});

afterEach(async () => {
	for (const moduleRef of running.splice(0)) {
		await moduleRef.close();
	}
});

afterAll(async () => {
	await wipeRedis();
	await redis.quit();
	await dataSource.destroy();
});

describe('Conexão com o Redis', () => {
	it('valida a conexão e falha rápido com Redis fora do ar', async () => {
		await expect(connectRedis({ ...redisConnection(), port: 1, keyPrefix: KEY_PREFIX })).rejects.toBeInstanceOf(
			RedisUnavailableError,
		);
	});

	it('não sobe a aplicação sem Redis', async () => {
		const port = process.env.REDIS_PORT;
		process.env.REDIS_PORT = '1';
		try {
			await expect(startApp()).rejects.toBeInstanceOf(RedisUnavailableError);
		} finally {
			process.env.REDIS_PORT = port;
		}
	});
});

describe('Filas com Redis e PostgreSQL reais', () => {
	it('roda uma vez só o mesmo jobId enfileirado duas vezes', async () => {
		const handler = recordingHandler(async (call) => {
			await markProcessed(call.id);
		});
		const app = await startApp({ githubEvents: { useValue: handler } });
		const producer = app.get(GithubEventsProducer);
		const event = await saveWebhookEvent();

		await producer.enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		await producer.enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		await waitFor(async () => (await queueOf(app, Queue.GITHUB_EVENTS).getCompletedCount()) === 1);
		await producer.enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		await sleep(200);

		expect(handler.calls.map((call) => call.id)).toEqual([event.id]);
		expect(handler.calls[0].context.correlationId).toBe(event.deliveryId);
	});

	it('tenta até o limite com backoff e deixa o job visível como falha', async () => {
		const handler = recordingHandler(() => Promise.reject(new Error('banco fora do ar')));
		const app = await startApp({ githubEvents: { useValue: handler } });
		const event = await saveWebhookEvent();

		await app.get(GithubEventsProducer).enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		await waitFor(async () => (await queueOf(app, Queue.GITHUB_EVENTS).getFailedCount()) === 1);

		expect(handler.calls).toHaveLength(ATTEMPTS);
		expect(handler.calls.map((call) => call.context.isLastAttempt)).toEqual([false, false, true]);
		const gaps = handler.calls.slice(1).map((call, index) => call.at - handler.calls[index].at);
		expect(gaps[0]).toBeGreaterThanOrEqual(BACKOFF_DELAY_MS * 0.5);
		expect(gaps[1]).toBeGreaterThanOrEqual(BACKOFF_DELAY_MS * 2 * 0.5);

		const [failed] = await queueOf(app, Queue.GITHUB_EVENTS).getFailed();
		expect(failed.id).toBe(`github-event-${event.deliveryId}`);
		expect(failed.attemptsMade).toBe(ATTEMPTS);
		expect(failed.failedReason).toBe('banco fora do ar');
	});

	it('reidrata no boot o que está pendente no banco e não o que já terminou', async () => {
		const received = await saveWebhookEvent();
		await saveWebhookEvent(WebhookEventStatus.PROCESSED);
		await saveWebhookEvent(WebhookEventStatus.FAILED);
		const pending = await saveNotification();
		await saveNotification(NotificationStatus.SENT);
		await saveNotification(NotificationStatus.UNKNOWN);
		const handler = recordingHandler(async (call) => {
			await markProcessed(call.id);
		});
		const sent: string[] = [];
		const sender: NotificationSender = {
			plan: () => Promise.resolve(),
			send: async (id) => {
				sent.push(id);
				await dataSource.getRepository(Notification).update({ id }, { status: NotificationStatus.SENT });
			},
		};

		await startApp({ githubEvents: { useValue: handler }, notifications: { useValue: sender } });
		await waitFor(() => handler.calls.length === 1 && sent.length === 1);

		expect(handler.calls.map((call) => call.id)).toEqual([received.id]);
		expect(sent).toEqual([pending.id]);
	});

	it('reidrata o trabalho pendente cujo job esgotou as tentativas', async () => {
		const event = await saveWebhookEvent();
		const notification = await saveNotification();
		const failing = recordingHandler(() => Promise.reject(new Error('banco fora do ar')));
		const failingSender: NotificationSender = {
			plan: () => Promise.resolve(),
			send: () => Promise.reject(new Error('banco fora do ar')),
		};
		const first = await startApp({
			githubEvents: { useValue: failing },
			notifications: { useValue: failingSender },
		});
		await waitFor(
			async () =>
				(await queueOf(first, Queue.GITHUB_EVENTS).getFailedCount()) === 1 &&
				(await queueOf(first, Queue.NOTIFICATIONS).getFailedCount()) === 1,
		);
		await stopApp(first);

		const handler = recordingHandler(async (call) => {
			await markProcessed(call.id);
		});
		const sent: string[] = [];
		const sender: NotificationSender = {
			plan: () => Promise.resolve(),
			send: async (id) => {
				sent.push(id);
				await dataSource.getRepository(Notification).update({ id }, { status: NotificationStatus.SENT });
			},
		};
		await startApp({ githubEvents: { useValue: handler }, notifications: { useValue: sender } });
		await waitFor(() => handler.calls.length === 1 && sent.length === 1);

		expect(handler.calls.map((call) => call.id)).toEqual([event.id]);
		expect(handler.calls[0].context.isLastAttempt).toBe(false);
		expect(sent).toEqual([notification.id]);
	});

	it('não perde trabalho quando a aplicação cai no meio do processamento e o Redis perde as filas', async () => {
		const events = [await saveWebhookEvent(), await saveWebhookEvent(), await saveWebhookEvent()];
		const stuck = recordingHandler(() => new Promise<void>(() => undefined));
		const first = await startApp({ githubEvents: { useValue: stuck } });
		const producer = first.get(GithubEventsProducer);
		for (const event of events) {
			await producer.enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		}
		await waitFor(() => stuck.calls.length === events.length);

		await first.get(GithubEventsProcessor, { strict: false }).worker.close(true);
		await stopApp(first);
		await wipeRedis();

		const handler = recordingHandler(async (call) => {
			await markProcessed(call.id);
		});
		await startApp({ githubEvents: { useValue: handler } });
		await waitFor(
			async () =>
				(await dataSource.getRepository(WebhookEvent).countBy({ status: WebhookEventStatus.PROCESSED })) ===
				events.length,
		);

		expect(handler.calls.map((call) => call.id).toSorted()).toEqual(events.map((event) => event.id).toSorted());
	});

	it('retoma depois do restart os jobs que ficaram na fila', async () => {
		const events = [await saveWebhookEvent(), await saveWebhookEvent()];
		const producerOnly = await startApp();
		for (const event of events) {
			await producerOnly
				.get(GithubEventsProducer)
				.enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		}
		await stopApp(producerOnly);

		const handler = recordingHandler(async (call) => {
			await markProcessed(call.id);
		});
		await startApp({ githubEvents: { useValue: handler } });
		await waitFor(() => handler.calls.length === events.length);
		await sleep(200);

		expect(handler.calls.map((call) => call.id).toSorted()).toEqual(events.map((event) => event.id).toSorted());
	});

	it('não reenvia automaticamente a notificação que deu timeout, nem depois do restart', async () => {
		const notification = await saveNotification();
		const attempts: string[] = [];
		const sender: NotificationSender = {
			plan: () => Promise.resolve(),
			send: (id) => {
				attempts.push(id);
				return Promise.reject(new DeliveryOutcomeUnknownError(id));
			},
		};
		const first = await startApp({ notifications: { useValue: sender } });
		await waitFor(async () => (await queueOf(first, Queue.NOTIFICATIONS).getFailedCount()) === 1);
		await sleep(BACKOFF_DELAY_MS * 4);

		expect(attempts).toEqual([notification.id]);
		const stored = await dataSource.getRepository(Notification).findOneByOrFail({ id: notification.id });
		expect(stored.status).toBe(NotificationStatus.UNKNOWN);

		await stopApp(first);
		await wipeRedis();
		await startApp({ notifications: { useValue: sender } });
		await sleep(300);

		expect(attempts).toEqual([notification.id]);
	});

	it('tenta de novo a notificação com falha temporária', async () => {
		const notification = await saveNotification();
		const attempts: string[] = [];
		const sender: NotificationSender = {
			plan: () => Promise.resolve(),
			send: async (id) => {
				attempts.push(id);
				if (attempts.length < 2) {
					throw new Error('503 do n8n');
				}
				await dataSource.getRepository(Notification).update({ id }, { status: NotificationStatus.SENT });
			},
		};

		await startApp({ notifications: { useValue: sender } });
		await waitFor(() => attempts.length === 2);

		expect(attempts).toEqual([notification.id, notification.id]);
	});
});

const serialized: { active: number; maxActive: number; done: string[] } = { active: 0, maxActive: 0, done: [] };

@Injectable()
class PullRequestHandler implements GithubEventHandler {
	constructor(private readonly lock: ResourceLock) {}

	process(webhookEventId: string): Promise<void> {
		return this.lock.runExclusive(pullRequestLockKey('repo-compartilhado', 1), async () => {
			serialized.active += 1;
			serialized.maxActive = Math.max(serialized.maxActive, serialized.active);
			await sleep(150);
			serialized.active -= 1;
			serialized.done.push(webhookEventId);
		});
	}
}

describe('Processamento serializado por PR', () => {
	it('não deixa dois workers atualizarem o mesmo PR ao mesmo tempo', async () => {
		const app = await startApp({ githubEvents: { useClass: PullRequestHandler } });
		const events = [await saveWebhookEvent(), await saveWebhookEvent(), await saveWebhookEvent()];
		for (const event of events) {
			await app.get(GithubEventsProducer).enqueue({ webhookEventId: event.id, deliveryId: event.deliveryId });
		}
		await waitFor(() => serialized.done.length === events.length);

		expect(GITHUB_EVENTS_CONCURRENCY).toBeGreaterThan(1);
		expect(serialized.maxActive).toBe(1);
		expect(await queueOf(app, Queue.GITHUB_EVENTS).getFailedCount()).toBe(0);
	});

	it('o lock no Redis só aceita um dono por vez e só o dono libera', async () => {
		const client = await connectRedis({ ...redisConnection(), keyPrefix: KEY_PREFIX });
		try {
			const lock = new RedisResourceLock(client);
			const key = pullRequestLockKey(randomUUID(), 1);
			let release: (() => void) | undefined;
			const holder = lock.runExclusive(
				key,
				() =>
					new Promise<void>((resolve) => {
						release = resolve;
					}),
			);
			await waitFor(async () => (await client.exists(key)) === 1);

			await expect(lock.runExclusive(key, () => Promise.resolve())).rejects.toBeInstanceOf(ResourceLockedError);
			expect(await client.ttl(key)).toBeGreaterThan(0);

			release?.();
			await holder;
			expect(await client.exists(key)).toBe(0);
			await expect(lock.runExclusive(key, () => Promise.resolve('livre'))).resolves.toBe('livre');
		} finally {
			await client.quit();
		}
	});
});

describe('Reconciliação agendada', () => {
	it('duas instâncias dividem um agendamento só e um job por repositório', async () => {
		const first = await startApp();
		const second = await startApp();
		for (const app of [first, second]) {
			await app.get(PrSyncProducer).scheduleReconciliation(60 * 60 * 1000);
			await app.get(PrSyncProducer).enqueueRepository('repo-1', 'teste');
		}
		const queue = queueOf(first, Queue.PR_SYNC);

		expect(await queue.getJobSchedulersCount()).toBe(1);
		const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized']);
		const names = jobs.map(({ name }) => name).toSorted((a, b) => a.localeCompare(b));
		expect(names).toEqual([PrSyncJob.RECONCILE_ALL, PrSyncJob.RECONCILE_REPOSITORY]);
	});
});

describe('Filas desligadas', () => {
	it('sobe sem Redis e usa dublês no lugar das filas', async () => {
		process.env.QUEUES_ENABLED = 'false';
		const port = process.env.REDIS_PORT;
		process.env.REDIS_PORT = '1';
		try {
			const app = await startApp();

			await expect(
				app.get(GithubEventsProducer).enqueue({ webhookEventId: 'x', deliveryId: 'y' }),
			).rejects.toThrow('QUEUES_ENABLED=false');
			expect(app.get(NotificationsProducer)).toBeInstanceOf(NotificationsProducer);
		} finally {
			process.env.QUEUES_ENABLED = 'true';
			process.env.REDIS_PORT = port;
		}
	});
});
