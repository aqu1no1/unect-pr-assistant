import { getQueueToken } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UnrecoverableError } from 'bullmq';
import type { DataSource } from 'typeorm';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationJob } from '@/notifications/enums/notification-job.enum.js';
import { NotificationKind } from '@/notifications/enums/notification-kind.enum.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { NotificationDeliveryService } from '@/notifications/notification-delivery.service.js';
import { NotificationPlanner } from '@/notifications/notification-planner.service.js';
import {
	DeliveryResult,
	NOTIFICATION_PROVIDER,
	TemporaryDeliveryError,
	type NotificationProvider,
} from '@/notifications/notification-provider.port.js';
import { DeliveryOutcomeUnknownError } from '@/notifications/notification-sender.port.js';
import { NotificationsModule } from '@/notifications/notifications.module.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { PENDING_ACTION_EVENTS, PendingActionEvent } from '@/pending-actions/events/pending-action.events.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { Queue } from '@/queues/queue.enum.js';
import { QueuesModule } from '@/queues/queues.module.js';
import { RescheduleJobError } from '@/queues/run-job.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const BUSINESS_TIME = new Date('2026-12-21T10:00:00-03:00');
const NIGHT = new Date('2026-12-21T22:00:00-03:00');
const context = { correlationId: 'teste', isLastAttempt: false };

const add = vi.fn<(name: string, data: unknown, options: unknown) => Promise<void>>();
const send = vi.fn<NotificationProvider['send']>();

let dataSource: DataSource;
let moduleRef: TestingModule;
let planner: NotificationPlanner;
let delivery: NotificationDeliveryService;
let sequence = 0;

interface Scenario {
	project: Project;
	pullRequest: PullRequest;
	responsible: User;
	action: PendingAction;
}

function next(): number {
	sequence += 1;
	return sequence;
}

async function saveUser(role = UserRole.MEMBER, telegram = true): Promise<User> {
	const id = next();
	return dataSource.getRepository(User).save(
		dataSource.getRepository(User).create({
			name: `Pessoa ${id}`,
			role,
			githubUserId: String(1000 + id),
			githubLogin: `pessoa-${id}`,
			telegramUserId: telegram ? String(5000 + id) : null,
		}),
	);
}

async function scenario(options: { exposeTitle?: boolean; telegram?: boolean; pendingSince?: Date } = {}) {
	const id = next();
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: `Projeto ${id}`, exposePrTitle: options.exposeTitle }));
	const repository = await dataSource.getRepository(Repository).save(
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: String(id),
			installationId: '1',
			fullName: `acme/repo-${id}`,
		}),
	);
	const responsible = await saveUser(UserRole.MEMBER, options.telegram ?? true);
	await dataSource.getRepository(ProjectMember).save(
		dataSource.getRepository(ProjectMember).create({
			projectId: project.id,
			userId: responsible.id,
			status: ProjectMemberStatus.ACTIVE,
			startedAt: new Date('2026-01-01T00:00:00Z'),
		}),
	);
	const pullRequest = await dataSource.getRepository(PullRequest).save(
		dataSource.getRepository(PullRequest).create({
			repositoryId: repository.id,
			number: 7,
			title: 'Título <secreto> do PR',
			authorGithubUserId: '1',
			authorLogin: 'autor',
			state: PullRequestState.OPEN,
			headSha: 'a'.repeat(40),
			openedAt: new Date('2026-12-01T10:00:00Z'),
			lastSyncedAt: new Date(),
		}),
	);
	const action = await dataSource.getRepository(PendingAction).save(
		dataSource.getRepository(PendingAction).create({
			pullRequestId: pullRequest.id,
			responsibleKind: ResponsibleKind.USER,
			responsibleGithubId: responsible.githubUserId ?? '',
			responsibleUserId: responsible.id,
			type: PendingActionType.REVIEW,
			cycle: 1,
			pendingSince: options.pendingSince ?? BUSINESS_TIME,
			dedupKey: `REVIEW:${pullRequest.id}:user-${responsible.githubUserId}:1`,
		}),
	);
	return { project, pullRequest, responsible, action } satisfies Scenario;
}

function notifications(): Promise<Notification[]> {
	return dataSource.getRepository(Notification).find({ order: { createdAt: 'ASC', dedupKey: 'ASC' } });
}

async function noticeFor(action: PendingAction): Promise<Notification> {
	await planner.planNotice(action.id, BUSINESS_TIME);
	return dataSource.getRepository(Notification).findOneByOrFail({ pendingActionId: action.id });
}

async function statusOf(notification: Notification): Promise<NotificationStatus> {
	return (await dataSource.getRepository(Notification).findOneByOrFail({ id: notification.id })).status;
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
			NotificationsModule,
		],
	})
		.overrideProvider(getQueueToken(Queue.NOTIFICATIONS))
		.useValue({ add })
		.overrideProvider(NOTIFICATION_PROVIDER)
		.useValue({ send })
		.compile();
	moduleRef.useLogger(false);
	await moduleRef.init();
	planner = moduleRef.get(NotificationPlanner);
	delivery = moduleRef.get(NotificationDeliveryService);
});

beforeEach(async () => {
	add.mockReset().mockResolvedValue(undefined);
	send.mockReset().mockResolvedValue(DeliveryResult.DELIVERED);
	vi.useFakeTimers({ now: BUSINESS_TIME, toFake: ['Date'] });
	await dataSource.query(
		`TRUNCATE "notifications", "pending_actions", "pull_requests", "repositories", "project_members", "projects", "users" CASCADE`,
	);
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	await moduleRef.close();
	await dataSource.destroy();
});

describe('Aviso imediato', () => {
	it('grava e enfileira um único aviso quando a pendência é criada, mesmo com o evento repetido', async () => {
		const { action, responsible } = await scenario();
		const events = moduleRef.get(EventEmitter2);

		await events.emitAsync(PENDING_ACTION_EVENTS.CREATED, new PendingActionEvent(action.id));
		await events.emitAsync(PENDING_ACTION_EVENTS.CREATED, new PendingActionEvent(action.id));

		const stored = await notifications();
		expect(stored).toMatchObject([
			{
				pendingActionId: action.id,
				recipientUserId: responsible.id,
				kind: NotificationKind.NOTICE,
				status: NotificationStatus.PENDING,
				dedupKey: `${action.id}:notice`,
			},
		]);
		expect(add).toHaveBeenCalledOnce();
		expect(add).toHaveBeenCalledWith(
			NotificationJob.SEND,
			expect.objectContaining({ notificationId: stored[0].id }),
			{ jobId: `notification-${stored[0].id}`, delay: 0 },
		);
	});

	it('adia para o horário comercial o aviso criado à noite', async () => {
		const { action } = await scenario();

		await planner.planNotice(action.id, NIGHT);

		expect(add.mock.calls[0][2]).toMatchObject({ delay: 11 * 60 * 60 * 1000 });
	});

	it('não avisa quem não tem Telegram vinculado', async () => {
		const { action } = await scenario({ telegram: false });

		await planner.planNotice(action.id, BUSINESS_TIME);

		expect(await notifications()).toEqual([]);
	});

	it('não avisa individualmente a review pedida a um time', async () => {
		const { action } = await scenario();
		await dataSource
			.getRepository(PendingAction)
			.update({ id: action.id }, { responsibleKind: ResponsibleKind.TEAM, responsibleUserId: null });

		await planner.planNotice(action.id, BUSINESS_TIME);

		expect(await notifications()).toEqual([]);
	});
});

describe('Envio', () => {
	it('envia ao chat privado com o conteúdo mínimo e marca como entregue', async () => {
		const { action, responsible } = await scenario();
		const notification = await noticeFor(action);

		await delivery.send(notification.id, context);

		expect(send).toHaveBeenCalledOnce();
		const [payload] = send.mock.calls[0];
		expect(payload).toMatchObject({ notificationId: notification.id, chatId: responsible.telegramUserId });
		expect(payload.text).toContain('PR: #7');
		expect(payload.text).not.toContain('secreto');
		const stored = await dataSource.getRepository(Notification).findOneByOrFail({ id: notification.id });
		expect(stored).toMatchObject({ status: NotificationStatus.SENT, attempts: 1 });
		expect(stored.sentAt).not.toBeNull();
	});

	it('mostra o título escapado só quando o projeto permite', async () => {
		const { action } = await scenario({ exposeTitle: true });
		const notification = await noticeFor(action);

		await delivery.send(notification.id, context);

		expect(send.mock.calls[0][0].text).toContain('Título: Título &lt;secreto&gt; do PR');
	});

	it('não envia de novo a notificação que já saiu', async () => {
		const { action } = await scenario();
		const notification = await noticeFor(action);

		await delivery.send(notification.id, context);
		await delivery.send(notification.id, context);

		expect(send).toHaveBeenCalledOnce();
	});

	it('cancela quando o vínculo com o projeto acaba entre o agendamento e o envio', async () => {
		const { action, responsible } = await scenario();
		const notification = await noticeFor(action);
		await dataSource
			.getRepository(ProjectMember)
			.update({ userId: responsible.id }, { status: ProjectMemberStatus.ENDED, endedAt: new Date() });

		await delivery.send(notification.id, context);

		expect(send).not.toHaveBeenCalled();
		expect(await statusOf(notification)).toBe(NotificationStatus.CANCELLED);
	});

	it.each([
		['o Telegram foi desvinculado', { telegramUserId: null }],
		['a pessoa foi inativada', { status: UserStatus.INACTIVE }],
	])('cancela quando %s', async (_, change: Partial<User>) => {
		const { action, responsible } = await scenario();
		const notification = await noticeFor(action);
		await dataSource.getRepository(User).update({ id: responsible.id }, change);

		await delivery.send(notification.id, context);

		expect(send).not.toHaveBeenCalled();
		expect(await statusOf(notification)).toBe(NotificationStatus.CANCELLED);
	});

	it('cancela quando a pendência já foi encerrada', async () => {
		const { action } = await scenario();
		const notification = await noticeFor(action);
		await dataSource
			.getRepository(PendingAction)
			.update({ id: action.id }, { status: PendingActionStatus.RESOLVED, resolvedAt: new Date() });

		await delivery.send(notification.id, context);

		expect(send).not.toHaveBeenCalled();
		expect(await statusOf(notification)).toBe(NotificationStatus.CANCELLED);
	});

	it('adia o envio para o horário comercial', async () => {
		const { action } = await scenario();
		const notification = await noticeFor(action);
		vi.setSystemTime(NIGHT);

		await expect(delivery.send(notification.id, context)).rejects.toEqual(
			new RescheduleJobError(11 * 60 * 60 * 1000, 'Fora do horário comercial'),
		);
		expect(send).not.toHaveBeenCalled();
	});

	it('respeita o Retry-After do 429 e conta a tentativa', async () => {
		const { action } = await scenario();
		const notification = await noticeFor(action);
		send.mockRejectedValue(new TemporaryDeliveryError('HTTP_429', 30_000));

		await expect(delivery.send(notification.id, context)).rejects.toBeInstanceOf(RescheduleJobError);

		expect(await dataSource.getRepository(Notification).findOneByOrFail({ id: notification.id })).toMatchObject({
			status: NotificationStatus.PENDING,
			attempts: 1,
			lastErrorCode: 'HTTP_429',
		});
	});

	it('marca como falha na última tentativa temporária', async () => {
		const { action } = await scenario();
		const notification = await noticeFor(action);
		send.mockRejectedValue(new TemporaryDeliveryError('HTTP_503'));

		await expect(delivery.send(notification.id, { ...context, isLastAttempt: true })).rejects.toBeInstanceOf(
			UnrecoverableError,
		);

		expect(await statusOf(notification)).toBe(NotificationStatus.FAILED);
	});

	it('repassa o resultado desconhecido sem marcar como enviado', async () => {
		const { action } = await scenario();
		const notification = await noticeFor(action);
		send.mockRejectedValue(new DeliveryOutcomeUnknownError(notification.id));

		await expect(delivery.send(notification.id, context)).rejects.toBeInstanceOf(DeliveryOutcomeUnknownError);

		expect(await dataSource.getRepository(Notification).findOneByOrFail({ id: notification.id })).toMatchObject({
			status: NotificationStatus.PENDING,
			attempts: 1,
			lastErrorCode: 'OUTCOME_UNKNOWN',
		});
	});
});

describe('Lembretes e escalonamento', () => {
	const pendingSince = new Date('2026-12-08T09:00:00-03:00');

	it('lembra no vencimento do prazo em horas úteis e no máximo uma vez por intervalo', async () => {
		const { action } = await scenario({ pendingSince: new Date('2026-12-16T10:00:00-03:00') });

		await planner.planReminders(new Date('2026-12-18T15:59:00-03:00'));
		await planner.planReminders(new Date('2026-12-18T16:00:00-03:00'));
		await planner.planReminders(new Date('2026-12-18T17:30:00-03:00'));
		await planner.planReminders(new Date('2026-12-21T10:30:00-03:00'));
		await planner.planReminders(new Date('2026-12-21T11:30:00-03:00'));

		expect((await notifications()).map(({ kind, dedupKey }) => ({ kind, dedupKey }))).toEqual([
			{ kind: NotificationKind.REMINDER, dedupKey: `${action.id}:reminder-1` },
			{ kind: NotificationKind.REMINDER, dedupKey: `${action.id}:reminder-2` },
		]);
	});

	it('continua a numeração a partir do maior lembrete já gravado', async () => {
		const { action, responsible } = await scenario({ pendingSince: new Date('2026-12-16T09:00:00-03:00') });
		const notificationsRepository = dataSource.getRepository(Notification);
		for (const number of [1, 3]) {
			await notificationsRepository.save(
				notificationsRepository.create({
					pendingActionId: action.id,
					recipientUserId: responsible.id,
					kind: NotificationKind.REMINDER,
					status: NotificationStatus.SENT,
					dedupKey: `${action.id}:reminder-${number}`,
					createdAt: new Date('2026-12-18T15:00:00-03:00'),
				}),
			);
		}

		await planner.planReminders(new Date('2026-12-21T16:00:00-03:00'));

		expect((await notifications()).map(({ dedupKey }) => dedupKey)).toEqual([
			`${action.id}:reminder-1`,
			`${action.id}:reminder-3`,
			`${action.id}:reminder-4`,
		]);
	});

	it('não manda dois lembretes seguidos depois do fim de semana', async () => {
		const { action } = await scenario({ pendingSince: new Date('2026-12-16T09:00:00-03:00') });

		for (const at of [
			'2026-12-18T15:00:00-03:00',
			'2026-12-21T09:00:00-03:00',
			'2026-12-21T10:00:00-03:00',
			'2026-12-21T17:45:00-03:00',
			'2026-12-22T09:00:00-03:00',
		]) {
			await planner.planReminders(new Date(at));
		}

		expect((await notifications()).map(({ dedupKey }) => dedupKey)).toEqual([
			`${action.id}:reminder-1`,
			`${action.id}:reminder-2`,
			`${action.id}:reminder-3`,
		]);
	});

	it('não planeja nada fora do horário comercial', async () => {
		await scenario({ pendingSince });

		expect(await planner.planReminders(NIGHT)).toBe(0);
		expect(await notifications()).toEqual([]);
	});

	it('escalona só para a gestão, uma vez por pessoa', async () => {
		const { action, responsible } = await scenario({ pendingSince });
		const manager = await saveUser(UserRole.DEVELOPMENT_MANAGER);
		const director = await saveUser(UserRole.PROJECT_DIRECTOR);
		await saveUser(UserRole.MEMBER);
		await saveUser(UserRole.DEVELOPMENT_MANAGER, false);
		const now = new Date('2026-12-21T10:30:00-03:00');

		await planner.planReminders(now);
		await planner.planReminders(now);

		const escalations = (await notifications()).filter(({ kind }) => kind === NotificationKind.ESCALATION);
		expect(escalations.map(({ recipientUserId }) => recipientUserId).toSorted()).toEqual(
			[manager.id, director.id].toSorted(),
		);
		expect(escalations.every(({ pendingActionId }) => pendingActionId === action.id)).toBe(true);
		expect(escalations.some(({ recipientUserId }) => recipientUserId === responsible.id)).toBe(false);
	});

	it('entrega o escalonamento à gestão mesmo sem vínculo ao projeto', async () => {
		const { action } = await scenario({ pendingSince });
		const manager = await saveUser(UserRole.DEVELOPMENT_MANAGER);
		await planner.planReminders(new Date('2026-12-21T10:30:00-03:00'));
		const escalation = await dataSource
			.getRepository(Notification)
			.findOneByOrFail({ pendingActionId: action.id, kind: NotificationKind.ESCALATION });

		await delivery.send(escalation.id, context);

		expect(send.mock.calls[0][0]).toMatchObject({
			chatId: manager.telegramUserId,
			kind: NotificationKind.ESCALATION,
		});
	});

	it('não entrega o escalonamento a quem deixou de ser da gestão', async () => {
		const { action } = await scenario({ pendingSince });
		const manager = await saveUser(UserRole.DEVELOPMENT_MANAGER);
		await planner.planReminders(new Date('2026-12-21T10:30:00-03:00'));
		const escalation = await dataSource
			.getRepository(Notification)
			.findOneByOrFail({ pendingActionId: action.id, kind: NotificationKind.ESCALATION });
		await dataSource.getRepository(User).update({ id: manager.id }, { role: UserRole.MEMBER });

		await delivery.send(escalation.id, context);

		expect(send).not.toHaveBeenCalled();
		expect(await statusOf(escalation)).toBe(NotificationStatus.CANCELLED);
	});
});
