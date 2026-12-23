import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { Public } from '@/auth/decorators/public.decorator.js';
import { ApplicationMetrics } from './application-metrics.js';
import { MetricsTokenGuard } from './guards/metrics-token.guard.js';

export const METRICS_ROUTE = 'metrics';

@Public()
@Controller(METRICS_ROUTE)
export class MetricsController {
	constructor(private readonly metrics: ApplicationMetrics) {}

	@Get()
	@UseGuards(MetricsTokenGuard)
	@Header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
	@Header('cache-control', 'no-store')
	scrape(): Promise<string> {
		return this.metrics.metrics();
	}
}
