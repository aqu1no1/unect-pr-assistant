import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { UnrecoverableError } from 'bullmq';
import { fakeJob } from '@/queues/testing/fake-job.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationJob, type NotificationJobData } from './enums/notification-job.enum.js';
import { NotificationStatus } from './enums/notification-status.enum.js';
import {
	DeliveryOutcomeUnknownError,
	NOTIFICATION_SENDER,
	type NotificationSender,
} from './notification-sender.port.js';
import { NotificationsProcessor } from './notifications.processor.js';

const data: NotificationJobData = { notificationId: 'notificacao-1', correlationId: 'notificacao-1' };

async function setup() {
	const sender = {
		send: vi.fn<NotificationSender['send']>().mockResolvedValue(undefined),
		plan: vi.fn<NotificationSender['plan']>().mockResolvedValue(undefined),
	};
	const notifications = { update: vi.fn<() => Promise<{ affected: number }>>().mockResolvedValue({ affected: 1 }) };
	const moduleRef = await Test.createTestingModule({
		providers: [
			NotificationsProcessor,
			{ provide: NOTIFICATION_SENDER, useValue: sender },
			{ provide: getRepositoryToken(Notification), useValue: notifications },
		],
	}).compile();
	return { sender, notifications, processor: moduleRef.get(NotificationsProcessor) };
}

describe('NotificationsProcessor', () => {
	it('envia a notificação do job', async () => {
		const { sender, notifications, processor } = await setup();

		await processor.process(fakeJob(NotificationJob.SEND, data), 'token');

		expect(sender.send).toHaveBeenCalledWith('notificacao-1', {
			correlationId: 'notificacao-1',
			isLastAttempt: false,
		});
		expect(notifications.update).not.toHaveBeenCalled();
	});

	it('planeja lembretes e escalonamentos no job agendado', async () => {
		const { sender, processor } = await setup();

		await processor.process(fakeJob(NotificationJob.PLAN, { correlationId: 'plan-notifications' }), 'token');

		expect(sender.plan).toHaveBeenCalledWith({ correlationId: 'plan-notifications', isLastAttempt: false });
		expect(sender.send).not.toHaveBeenCalled();
	});

	it('recusa o envio sem notificationId', async () => {
		const { sender, processor } = await setup();

		await expect(
			processor.process(fakeJob(NotificationJob.SEND, { correlationId: 'sem-id' }), 'token'),
		).rejects.toBeInstanceOf(UnrecoverableError);
		expect(sender.send).not.toHaveBeenCalled();
	});

	it('relança falha temporária para tentar de novo', async () => {
		const { sender, notifications, processor } = await setup();
		sender.send.mockRejectedValue(new Error('503 do n8n'));

		await expect(processor.process(fakeJob(NotificationJob.SEND, data), 'token')).rejects.toThrow('503 do n8n');
		expect(notifications.update).not.toHaveBeenCalled();
	});

	it('marca como desconhecido e não tenta de novo quando o envio dá timeout', async () => {
		const { sender, notifications, processor } = await setup();
		sender.send.mockRejectedValue(new DeliveryOutcomeUnknownError('notificacao-1'));

		await expect(processor.process(fakeJob(NotificationJob.SEND, data), 'token')).rejects.toBeInstanceOf(
			UnrecoverableError,
		);
		expect(notifications.update).toHaveBeenCalledWith(
			{ id: 'notificacao-1', status: NotificationStatus.PENDING },
			{ status: NotificationStatus.UNKNOWN },
		);
	});
});
