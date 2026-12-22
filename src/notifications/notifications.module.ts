import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '@/auth/auth.module.js';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { Notification } from './entities/notification.entity.js';
import { PendingActionCreatedListener } from './listeners/pending-action-created.listener.js';
import { NotificationDeliveryService } from './notification-delivery.service.js';
import { NotificationPlanner } from './notification-planner.service.js';
import { NOTIFICATION_PROVIDER, type NotificationProvider } from './notification-provider.port.js';
import { NOTIFICATION_SETTINGS, notificationSettings } from './notification-settings.js';
import { NotificationsScheduler } from './notifications.scheduler.js';
import { MockNotificationProvider } from './providers/mock-notification.provider.js';
import { N8nNotificationProvider } from './providers/n8n-notification.provider.js';

type Config = ConfigService<EnvironmentVariables, true>;

@Module({
	imports: [TypeOrmModule.forFeature([Notification]), AuthModule],
	providers: [
		{ provide: NOTIFICATION_SETTINGS, inject: [ConfigService], useFactory: notificationSettings },
		MockNotificationProvider,
		{
			provide: NOTIFICATION_PROVIDER,
			inject: [ConfigService, MockNotificationProvider],
			useFactory: (config: Config, mock: MockNotificationProvider): NotificationProvider =>
				config.get('NOTIFICATIONS_PROVIDER', { infer: true }) === 'n8n'
					? new N8nNotificationProvider({
							webhookUrl: config.get('N8N_WEBHOOK_URL', { infer: true }),
							serviceToken: config.get('N8N_SERVICE_TOKEN', { infer: true }),
						})
					: mock,
		},
		NotificationPlanner,
		NotificationDeliveryService,
		PendingActionCreatedListener,
		NotificationsScheduler,
	],
	exports: [NotificationDeliveryService, NotificationPlanner],
})
export class NotificationsModule {}
