import { Module } from '@nestjs/common';
import { ApplicationMetrics } from './application-metrics.js';
import { MetricsController } from './metrics.controller.js';

@Module({
	controllers: [MetricsController],
	providers: [ApplicationMetrics],
})
export class MetricsModule {}
