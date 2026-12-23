import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { NotificationJob } from '@/notifications/enums/notification-job.enum.js';
import { NotificationsProducer } from '@/notifications/notifications.producer.js';
import { PrSyncJob } from '@/pull-requests/enums/pr-sync-job.enum.js';
import { PrSyncProducer } from '@/pull-requests/pr-sync.producer.js';
import { GithubEventJob } from '@/webhooks/enums/github-event-job.enum.js';
import { GithubEventsProducer } from '@/webhooks/github-events.producer.js';
import { RETENTION_PATTERN, RETENTION_SCHEDULER_ID, RetentionProducer } from '@/retention/retention.producer.js';
import { RetentionJob } from '@/retention/enums/retention-job.enum.js';
import { Queue } from './queue.enum.js';

async function setup() {
	const queues = {
		[Queue.GITHUB_EVENTS]: { add: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) },
		[Queue.PR_SYNC]: { add: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) },
		[Queue.NOTIFICATIONS]: { add: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) },
		[Queue.MAINTENANCE]: {
			add: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
			upsertJobScheduler: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
		},
	};
	const moduleRef = await Test.createTestingModule({
		providers: [
			GithubEventsProducer,
			PrSyncProducer,
			NotificationsProducer,
			RetentionProducer,
			...Object.values(Queue).map((name) => ({ provide: getQueueToken(name), useValue: queues[name] })),
		],
	}).compile();
	return { queues, moduleRef };
}

describe('Producers', () => {
	it('enfileira o evento do GitHub com jobId da entrega e payload só de IDs', async () => {
		const { queues, moduleRef } = await setup();

		await moduleRef.get(GithubEventsProducer).enqueue({ webhookEventId: 'evento-1', deliveryId: 'entrega-1' });

		expect(queues[Queue.GITHUB_EVENTS].add).toHaveBeenCalledWith(
			GithubEventJob.PROCESS,
			{ webhookEventId: 'evento-1', correlationId: 'entrega-1' },
			{ jobId: 'github-event-entrega-1' },
		);
	});

	it('enfileira a notificação com jobId da notificação', async () => {
		const { queues, moduleRef } = await setup();

		await moduleRef.get(NotificationsProducer).enqueue('notificacao-1');

		expect(queues[Queue.NOTIFICATIONS].add).toHaveBeenCalledWith(
			NotificationJob.SEND,
			{ notificationId: 'notificacao-1', correlationId: 'notificacao-1' },
			{ jobId: 'notification-notificacao-1', delay: 0 },
		);
	});

	it('adia a notificação para o horário comercial', async () => {
		const { queues, moduleRef } = await setup();

		await moduleRef.get(NotificationsProducer).enqueue('notificacao-1', 60_000);

		expect(queues[Queue.NOTIFICATIONS].add).toHaveBeenCalledWith(
			NotificationJob.SEND,
			{ notificationId: 'notificacao-1', correlationId: 'notificacao-1' },
			{ jobId: 'notification-notificacao-1', delay: 60_000 },
		);
	});

	it('enfileira a reconciliação do repositório sem reter o job, para não barrar a próxima', async () => {
		const { queues, moduleRef } = await setup();

		await moduleRef.get(PrSyncProducer).enqueueRepository('repo-1', 'cadastro');

		expect(queues[Queue.PR_SYNC].add).toHaveBeenCalledWith(
			PrSyncJob.RECONCILE_REPOSITORY,
			{ repositoryId: 'repo-1', correlationId: 'cadastro' },
			{ jobId: 'pr-sync-repo-1', removeOnComplete: true, removeOnFail: true },
		);
	});

	it('agenda a retenção uma vez por dia, no fuso configurado', async () => {
		const { queues, moduleRef } = await setup();

		await moduleRef.get(RetentionProducer).scheduleDaily('America/Sao_Paulo');

		expect(queues[Queue.MAINTENANCE].upsertJobScheduler).toHaveBeenCalledWith(
			RETENTION_SCHEDULER_ID,
			{ pattern: RETENTION_PATTERN, tz: 'America/Sao_Paulo' },
			{
				name: RetentionJob.PURGE,
				data: { correlationId: RETENTION_SCHEDULER_ID },
				opts: { removeOnComplete: true, removeOnFail: true },
			},
		);
	});
});
