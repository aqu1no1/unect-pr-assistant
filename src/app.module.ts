import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './config/env.validation.js';
import { HealthModule } from './health/health.module.js';
import { LoggerModule } from './logger/logger.module.js';

@Module({
	imports: [ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }), LoggerModule, HealthModule],
})
export class AppModule {}
