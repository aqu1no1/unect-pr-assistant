import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Redis } from 'ioredis';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { GithubModule } from '@/github/github.module.js';
import { REDIS_CLIENT } from '@/queues/redis.js';
import { RedisThrottlerStorage } from '@/rate-limit/redis-throttler-storage.js';
import { User } from '@/users/entities/user.entity.js';
import { ACCOUNT_LINK_RATE_LIMIT } from './account-links.constants.js';
import { AccountLinksController } from './account-links.controller.js';
import { AccountLinksService } from './account-links.service.js';
import { AccountLinkRequest } from './entities/account-link-request.entity.js';

@Module({
	imports: [
		TypeOrmModule.forFeature([AccountLinkRequest, User, AuditLog]),
		GithubModule,
		ThrottlerModule.forRootAsync({
			inject: [{ token: REDIS_CLIENT, optional: true }],
			useFactory: (redis?: Redis) => ({
				throttlers: [ACCOUNT_LINK_RATE_LIMIT],
				storage: redis === undefined ? undefined : new RedisThrottlerStorage(redis),
			}),
		}),
	],
	controllers: [AccountLinksController],
	providers: [AccountLinksService],
})
export class AccountLinksModule {}
