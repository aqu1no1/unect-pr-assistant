import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import request from 'supertest';
import {
	GITHUB_READ_PORT,
	type GithubPullRequest,
	type GithubReadPort,
	type GithubReview,
} from '@/github/github-read.port.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationKind } from '@/notifications/enums/notification-kind.enum.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { NotificationDeliveryService } from '@/notifications/notification-delivery.service.js';
import { NotificationPlanner } from '@/notifications/notification-planner.service.js';
import {
	DeliveryResult,
	NOTIFICATION_PROVIDER,
	type NotificationPayload,
} from '@/notifications/notification-provider.port.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { Queue } from '@/queues/queue.enum.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { GithubEventProcessingService } from '@/webhooks/github-event-processing.service.js';
import { signGithubPayload } from '@/webhooks/github-signature.js';
import { asTelegramUser, startApp, type AppUnderTest } from '@test/app-under-test.js';

const SECRET = process.env.GITHUB_WEBHOOK_SECRET ?? '';
const MONDAY_10H = new Date('2026-12-21T10:00:00-03:00');
const WEDNESDAY_17H = new Date('2026-12-23T17:00:00-03:00');
const GITHUB_REPOSITORY_ID = 99;
const AUTHOR = { id: '10', login: 'autor', telegram: '7010' };
const REVIEWER = { id: '20', login: 'revisora', telegram: '7020' };
const HEAD = 'a'.repeat(40);
const NEW_HEAD = 'b'.repeat(40);
const context = { correlationId: 'aceite', isLastAttempt: false };

interface QueuedJob {
	queue: Queue;
	name: string;
	data: Record<string, unknown>;
}

interface GithubState {
	pull: GithubPullRequest;
	reviews: GithubReview[];
	requested: string[];
}

const queued: QueuedJob[] = [];
const sent: NotificationPayload[] = [];
let github: GithubState;
let subject: AppUnderTest;
let reviewerMembership: ProjectMember;

function fakeQueue(queue: Queue) {
	return {
		add: (name: string, data: Record<string, unknown>) => {
			queued.push({ queue, name, data });
			return Promise.resolve();
		},
		addBulk: () => Promise.resolve([]),
		upsertJobScheduler: () => Promise.resolve(),
		getJobCounts: () => Promise.resolve({}),
	};
}

function githubPull(overrides: Partial<GithubPullRequest> = {}): GithubPullRequest {
	return {
		number: 7,
		title: 'Ajusta a validação',
		state: 'open',
		draft: false,
		merged: false,
		author: { id: AUTHOR.id, login: AUTHOR.login },
		headSha: HEAD,
		baseRef: 'main',
		createdAt: MONDAY_10H,
		updatedAt: MONDAY_10H,
		closedAt: null,
		mergedAt: null,
		mergeable: true,
		mergeableState: 'clean',
		...overrides,
	};
}

const githubRead: Partial<GithubReadPort> = {
	getPullRequest: () => Promise.resolve(github.pull),
	listReviews: () => Promise.resolve(github.reviews),
	listRequestedReviewers: () =>
		Promise.resolve({ users: github.requested.map((id) => ({ id, login: `login-${id}` })), teams: [] }),
	getCommitChecks: (_repository, sha) => Promise.resolve({ sha, checkRuns: [], statuses: [] }),
	getBranchRules: () => Promise.resolve(null),
};

function deliver(action: string, options: { deliveryId?: string; secret?: string } = {}) {
	const body = JSON.stringify({
		action,
		installation: { id: 1 },
		repository: { id: GITHUB_REPOSITORY_ID },
		pull_request: { number: 7, head: { sha: github.pull.headSha } },
	});
	return request(subject.app.getHttpServer())
		.post('/webhooks/github')
		.set({
			'content-type': 'application/json',
			'x-github-delivery': options.deliveryId ?? randomUUID(),
			'x-github-event': 'pull_request',
			'x-hub-signature-256': signGithubPayload(Buffer.from(body), options.secret ?? SECRET),
		})
		.send(body);
}

function takeJobs(queue: Queue): QueuedJob[] {
	const taken = queued.filter((job) => job.queue === queue);
	queued.splice(0, queued.length, ...queued.filter((job) => job.queue !== queue));
	return taken;
}

async function processWebhooks(): Promise<void> {
	const processing = subject.app.get(GithubEventProcessingService);
	for (const job of takeJobs(Queue.GITHUB_EVENTS)) {
		await processing.process(String(job.data.webhookEventId), context);
	}
}

async function notifications(): Promise<Notification[]> {
	return subject.dataSource.getRepository(Notification).find({ order: { createdAt: 'ASC' } });
}

async function settle(): Promise<void> {
	let previous = -1;
	for (;;) {
		await new Promise((resolve) => setTimeout(resolve, 50));
		const count = (await notifications()).length + queued.length;
		if (count === previous) {
			return;
		}
		previous = count;
	}
}

async function deliverNotifications(): Promise<string[]> {
	await settle();
	const delivery = subject.app.get(NotificationDeliveryService);
	const before = sent.length;
	for (const job of takeJobs(Queue.NOTIFICATIONS)) {
		await delivery.send(String(job.data.notificationId), context);
	}
	return sent.slice(before).map((payload) => payload.chatId);
}

async function event(action: string): Promise<string[]> {
	await deliver(action).expect(202);
	await processWebhooks();
	return deliverNotifications();
}

async function openActions(): Promise<PendingAction[]> {
	return subject.dataSource
		.getRepository(PendingAction)
		.find({ where: { status: PendingActionStatus.OPEN }, order: { createdAt: 'ASC' } });
}

async function saveMember(person: typeof AUTHOR, project: Project, role = UserRole.MEMBER): Promise<ProjectMember> {
	const user = await subject.dataSource.getRepository(User).save(
		subject.dataSource.getRepository(User).create({
			name: person.login,
			role,
			githubUserId: person.id,
			githubLogin: person.login,
			telegramUserId: person.telegram,
		}),
	);
	return subject.dataSource.getRepository(ProjectMember).save(
		subject.dataSource.getRepository(ProjectMember).create({
			projectId: project.id,
			userId: user.id,
			status: ProjectMemberStatus.ACTIVE,
			startedAt: new Date('2026-01-01T00:00:00Z'),
		}),
	);
}

beforeAll(async () => {
	vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
	vi.setSystemTime(MONDAY_10H);
	subject = await startApp((builder) => {
		let configured = builder
			.overrideProvider(GITHUB_READ_PORT)
			.useValue(githubRead)
			.overrideProvider(NOTIFICATION_PROVIDER)
			.useValue({
				send: (payload: NotificationPayload) => {
					sent.push(payload);
					return Promise.resolve(DeliveryResult.DELIVERED);
				},
			});
		for (const queue of Object.values(Queue)) {
			configured = configured.overrideProvider(getQueueToken(queue)).useValue(fakeQueue(queue));
		}
		return configured;
	});
});

beforeEach(async () => {
	vi.setSystemTime(MONDAY_10H);
	queued.length = 0;
	sent.length = 0;
	github = { pull: githubPull(), reviews: [], requested: [] };
	await subject.dataSource.query(
		`TRUNCATE "notifications", "pending_actions", "pull_requests", "webhook_events", "repositories", "project_members", "projects", "users" CASCADE`,
	);
	const project = await subject.dataSource
		.getRepository(Project)
		.save(subject.dataSource.getRepository(Project).create({ name: 'Projeto piloto' }));
	await subject.dataSource.getRepository(Repository).save(
		subject.dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: String(GITHUB_REPOSITORY_ID),
			installationId: '1',
			fullName: 'acme/piloto',
		}),
	);
	await saveMember(AUTHOR, project);
	reviewerMembership = await saveMember(REVIEWER, project);
});

afterAll(async () => {
	vi.useRealTimers();
	await subject.close();
});

it('review pedida: a revisora recebe um aviso e, vencido o prazo, um único lembrete', async () => {
	github.requested = [REVIEWER.id];

	expect(await event('review_requested')).toEqual([REVIEWER.telegram]);
	expect(await event('synchronize')).toEqual([]);

	vi.setSystemTime(WEDNESDAY_17H);
	const planner = subject.app.get(NotificationPlanner);
	await planner.planReminders(WEDNESDAY_17H);
	await planner.planReminders(WEDNESDAY_17H);

	expect(await deliverNotifications()).toEqual([REVIEWER.telegram]);
	expect((await notifications()).map(({ kind }) => kind)).toEqual([
		NotificationKind.NOTICE,
		NotificationKind.REMINDER,
	]);
});

it('changes requested avisa o autor; o novo push com novo pedido avisa a revisora de novo', async () => {
	github.requested = [REVIEWER.id];
	expect(await event('review_requested')).toEqual([REVIEWER.telegram]);

	github.requested = [];
	github.reviews = [
		{
			id: '1',
			reviewer: { id: REVIEWER.id, login: REVIEWER.login },
			state: 'CHANGES_REQUESTED',
			commitId: HEAD,
			submittedAt: new Date(MONDAY_10H.getTime() + 60_000),
		},
	];
	expect(await event('submitted')).toEqual([AUTHOR.telegram]);

	github.pull = githubPull({ headSha: NEW_HEAD, updatedAt: new Date(MONDAY_10H.getTime() + 120_000) });
	github.requested = [REVIEWER.id];
	expect(await event('synchronize')).toEqual([REVIEWER.telegram]);

	const reviews = (await subject.dataSource.getRepository(PendingAction).find({ order: { cycle: 'ASC' } })).filter(
		(action) => action.type === PendingActionType.REVIEW,
	);
	expect(reviews.map(({ cycle, status }) => [cycle, status])).toEqual([
		[1, PendingActionStatus.RESOLVED],
		[2, PendingActionStatus.OPEN],
	]);
});

it('conflito confirmado avisa o autor; mergeable desconhecido não avisa ninguém', async () => {
	github.pull = githubPull({ mergeable: null, mergeableState: 'unknown' });
	expect(await event('synchronize')).toEqual([]);
	expect(await openActions()).toEqual([]);

	github.pull = githubPull({ mergeable: false, mergeableState: 'dirty' });
	expect(await event('synchronize')).toEqual([AUTHOR.telegram]);
	expect((await openActions()).map(({ type }) => type)).toEqual([PendingActionType.CONFLICT]);
});

it('PR mergeado encerra as pendências e não avisa ninguém', async () => {
	github.requested = [REVIEWER.id];
	await deliver('review_requested').expect(202);
	await processWebhooks();
	await settle();

	github.pull = githubPull({ state: 'closed', merged: true, mergedAt: new Date(), closedAt: new Date() });
	github.requested = [];
	expect(await event('closed')).toEqual([]);

	expect(await openActions()).toEqual([]);
	expect((await notifications()).map(({ status }) => status)).toEqual([NotificationStatus.CANCELLED]);
});

it('vínculo encerrado: ninguém é avisado', async () => {
	await subject.dataSource
		.getRepository(ProjectMember)
		.update({ id: reviewerMembership.id }, { status: ProjectMemberStatus.ENDED, endedAt: new Date() });
	github.requested = [REVIEWER.id];

	expect(await event('review_requested')).toEqual([]);
	expect(await notifications()).toEqual([]);
});

it('webhook forjado ou repetido não tem efeito', async () => {
	github.requested = [REVIEWER.id];
	const deliveryId = randomUUID();

	await deliver('review_requested', { secret: 'outro-segredo-qualquer' }).expect(401);
	expect(await subject.dataSource.getRepository(WebhookEvent).count()).toBe(0);

	await deliver('review_requested', { deliveryId }).expect(202);
	await deliver('review_requested', { deliveryId }).expect(202);
	expect(await subject.dataSource.getRepository(WebhookEvent).count()).toBe(1);
	expect(takeJobs(Queue.GITHUB_EVENTS)).toHaveLength(1);
});

it('assessor não enxerga projeto de outro time; gestor enxerga', async () => {
	const other = await subject.dataSource
		.getRepository(Project)
		.save(subject.dataSource.getRepository(Project).create({ name: 'Outro time' }));
	await saveMember({ id: '30', login: 'gestora', telegram: '7030' }, other, UserRole.DEVELOPMENT_MANAGER);

	const member = await request(subject.app.getHttpServer())
		.get('/api/projects')
		.set(asTelegramUser(AUTHOR.telegram))
		.expect(200);
	const manager = await request(subject.app.getHttpServer())
		.get('/api/projects')
		.set(asTelegramUser('7030'))
		.expect(200);

	expect(member.body.data.map(({ name }: { name: string }) => name)).toEqual(['Projeto piloto']);
	expect(manager.body.data.map(({ name }: { name: string }) => name)).toEqual(['Outro time', 'Projeto piloto']);
	await request(subject.app.getHttpServer())
		.get(`/api/projects/${other.id}/pull-requests`)
		.set(asTelegramUser(AUTHOR.telegram))
		.expect(404);
});
