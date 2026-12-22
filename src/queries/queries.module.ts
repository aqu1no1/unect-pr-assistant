import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '@/auth/auth.module.js';
import { NOTIFICATION_SETTINGS, notificationSettings } from '@/notifications/notification-settings.js';
import { QueriesController } from './queries.controller.js';
import { QueriesService } from './queries.service.js';

@Module({
	imports: [AuthModule],
	controllers: [QueriesController],
	providers: [
		{ provide: NOTIFICATION_SETTINGS, inject: [ConfigService], useFactory: notificationSettings },
		QueriesService,
	],
})
export class QueriesModule {}
