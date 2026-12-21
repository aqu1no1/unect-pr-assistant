import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { GithubModule } from './github/github.module.js';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from './logger/logger.module.js';
import { QueuesModule } from './queues/queues.module.js';

@Module({
	imports: [
		ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
		LoggerModule,
		DatabaseModule,
		AuthModule,
		GithubModule,
		QueuesModule.forRoot(),
		HealthModule,
	],
})
export class AppModule {}
