import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { buildPinoHttpOptions } from './pino-options.js';

@Module({
	imports: [
		PinoLoggerModule.forRootAsync({
			inject: [ConfigService],
			useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
				pinoHttp: buildPinoHttpOptions(
					config.get('NODE_ENV', { infer: true }),
					config.get('LOG_LEVEL', { infer: true }),
				),
			}),
		}),
	],
})
export class LoggerModule {}
