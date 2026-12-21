import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestsModule } from '@/pull-requests/pull-requests.module.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { WebhookEvent } from './entities/webhook-event.entity.js';
import { GithubEventProcessingService } from './github-event-processing.service.js';
import { GithubWebhookController } from './github-webhook.controller.js';
import { GithubWebhookService } from './github-webhook.service.js';

@Module({
	imports: [TypeOrmModule.forFeature([WebhookEvent, Repository, PullRequest]), PullRequestsModule],
	controllers: [GithubWebhookController],
	providers: [GithubWebhookService, GithubEventProcessingService],
	exports: [GithubEventProcessingService],
})
export class WebhooksModule {}
