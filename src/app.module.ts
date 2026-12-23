import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AccountLinksModule } from './account-links/account-links.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { GithubModule } from './github/github.module.js';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from './logger/logger.module.js';
import { MetricsModule } from './metrics/metrics.module.js';
import { NotificationDeliveryService } from './notifications/notification-delivery.service.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { NotificationsWorkerModule } from './notifications/notifications-worker.module.js';
import { QueriesModule } from './queries/queries.module.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';
import { RetentionWorkerModule } from './retention/retention-worker.module.js';
import { RetentionModule } from './retention/retention.module.js';
import { RetentionService } from './retention/retention.service.js';
import { PrSyncWorkerModule } from './pull-requests/pr-sync-worker.module.js';
import { PullRequestReconciliationService } from './pull-requests/pull-request-reconciliation.service.js';
import { PullRequestsModule } from './pull-requests/pull-requests.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { GithubEventProcessingService } from './webhooks/github-event-processing.service.js';
import { GithubEventsWorkerModule } from './webhooks/github-events-worker.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
	imports: [
		ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
		EventEmitterModule.forRoot(),
		LoggerModule,
		DatabaseModule,
		AuthModule,
		GithubModule,
		QueuesModule.forRoot(),
		RateLimitModule,
		PullRequestsModule,
		PrSyncWorkerModule.register({
			imports: [PullRequestsModule],
			handler: { useExisting: PullRequestReconciliationService },
		}),
		WebhooksModule,
		GithubEventsWorkerModule.register({
			imports: [WebhooksModule],
			handler: { useExisting: GithubEventProcessingService },
		}),
		NotificationsModule,
		NotificationsWorkerModule.register({
			imports: [NotificationsModule],
			handler: { useExisting: NotificationDeliveryService },
		}),
		RetentionModule,
		RetentionWorkerModule.register({
			imports: [RetentionModule],
			handler: { useExisting: RetentionService },
		}),
		AccountLinksModule,
		QueriesModule,
		AdminModule,
		HealthModule,
		MetricsModule,
	],
})
export class AppModule {}
