import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { DependencyHealth } from './dependency-health.js';
import { HealthController } from './health.controller.js';

@Module({
	imports: [TerminusModule],
	controllers: [HealthController],
	providers: [DependencyHealth],
})
export class HealthModule {}
