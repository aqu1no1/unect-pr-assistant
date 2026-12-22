import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GithubModule } from '@/github/github.module.js';
import { PendingActionsModule } from '@/pending-actions/pending-actions.module.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { PullRequest } from './entities/pull-request.entity.js';
import { PrSyncScheduler } from './pr-sync.scheduler.js';
import { PullRequestFactsService } from './pull-request-facts.service.js';
import { PullRequestReconciliationService } from './pull-request-reconciliation.service.js';
import { PullRequestRefreshService } from './pull-request-refresh.service.js';

@Module({
	imports: [TypeOrmModule.forFeature([PullRequest, Repository]), GithubModule, PendingActionsModule],
	providers: [PullRequestFactsService, PullRequestRefreshService, PullRequestReconciliationService, PrSyncScheduler],
	exports: [PullRequestRefreshService, PullRequestReconciliationService],
})
export class PullRequestsModule {}
