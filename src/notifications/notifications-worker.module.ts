import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { registerWorker, type WorkerRegistration } from '@/queues/worker-module.js';
import { Notification } from './entities/notification.entity.js';
import { NOTIFICATION_SENDER, type NotificationSender } from './notification-sender.port.js';
import { NotificationsProcessor } from './notifications.processor.js';

@Module({})
export class NotificationsWorkerModule {
	static register(registration: WorkerRegistration<NotificationSender>) {
		return registerWorker(
			{
				module: NotificationsWorkerModule,
				processor: NotificationsProcessor,
				handlerToken: NOTIFICATION_SENDER,
				imports: [TypeOrmModule.forFeature([Notification])],
			},
			registration,
		);
	}
}
