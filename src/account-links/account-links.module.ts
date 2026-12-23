import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { GithubModule } from '@/github/github.module.js';
import { User } from '@/users/entities/user.entity.js';
import { AccountLinksController } from './account-links.controller.js';
import { AccountLinksService } from './account-links.service.js';
import { AccountLinkRequest } from './entities/account-link-request.entity.js';

@Module({
	imports: [TypeOrmModule.forFeature([AccountLinkRequest, User, AuditLog]), GithubModule],
	controllers: [AccountLinksController],
	providers: [AccountLinksService],
})
export class AccountLinksModule {}
