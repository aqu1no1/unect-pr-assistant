import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GithubModule } from '@/github/github.module.js';
import { PullRequest } from './entities/pull-request.entity.js';
import { PullRequestRefreshService } from './pull-request-refresh.service.js';

@Module({
	imports: [TypeOrmModule.forFeature([PullRequest]), GithubModule],
	providers: [PullRequestRefreshService],
	exports: [PullRequestRefreshService],
})
export class PullRequestsModule {}
