import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccountLinksModule } from './account-links/account-links.module.js';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { GithubModule } from './github/github.module.js';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from './logger/logger.module.js';
import { QueuesModule } from './queues/queues.module.js';
import { GithubEventProcessingService } from './webhooks/github-event-processing.service.js';
import { GithubEventsWorkerModule } from './webhooks/github-events-worker.module.js';
import { WebhooksModule } from './webhooks/webhooks.module.js';

@Module({
	imports: [
		ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
		LoggerModule,
		DatabaseModule,
		AuthModule,
		GithubModule,
		QueuesModule.forRoot(),
		WebhooksModule,
		GithubEventsWorkerModule.register({
			imports: [WebhooksModule],
			handler: { useExisting: GithubEventProcessingService },
		}),
		AccountLinksModule,
		HealthModule,
	],
})
export class AppModule {}
