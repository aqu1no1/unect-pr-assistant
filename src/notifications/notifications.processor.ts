import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { UnrecoverableError, type Job } from 'bullmq';
import type { Repository } from 'typeorm';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { isLastAttempt, jobName, type QueueJob } from '@/queues/job-context.js';
import { Queue } from '@/queues/queue.enum.js';
import { runJob } from '@/queues/run-job.js';
import { logFailedJob } from '@/queues/worker-events.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationJob, type NotificationJobData } from './enums/notification-job.enum.js';
import { NotificationStatus } from './enums/notification-status.enum.js';
import {
	DeliveryOutcomeUnknownError,
	NOTIFICATION_SENDER,
	type NotificationSender,
} from './notification-sender.port.js';

@Processor(Queue.NOTIFICATIONS)
export class NotificationsProcessor extends WorkerHost implements OnApplicationBootstrap {
	private readonly logger = new Logger(NotificationsProcessor.name);

	constructor(
		@Inject(NOTIFICATION_SENDER) private readonly sender: NotificationSender,
		@InjectRepository(Notification) private readonly notifications: Repository<Notification>,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {
		super();
	}

	onApplicationBootstrap(): void {
		this.worker.concurrency = this.config.get('NOTIFICATIONS_CONCURRENCY', { infer: true });
	}

	async process(job: QueueJob<NotificationJobData>, token?: string): Promise<void> {
		await runJob(job, token, async () => {
			switch (jobName(Object.values(NotificationJob), job)) {
				case NotificationJob.SEND:
					await this.send(job);
					return;
			}
		});
	}

	@OnWorkerEvent('failed')
	onFailed(job: Job | undefined, error: Error): void {
		logFailedJob(this.logger, job, error);
	}

	private async send(job: QueueJob<NotificationJobData>): Promise<void> {
		const { notificationId, correlationId } = job.data;
		try {
			await this.sender.send(notificationId, { correlationId, isLastAttempt: isLastAttempt(job) });
		} catch (error) {
			if (!(error instanceof DeliveryOutcomeUnknownError)) {
				throw error;
			}
			await this.notifications.update(
				{ id: notificationId, status: NotificationStatus.PENDING },
				{ status: NotificationStatus.UNKNOWN },
			);
			throw new UnrecoverableError(error.message);
		}
	}
}
