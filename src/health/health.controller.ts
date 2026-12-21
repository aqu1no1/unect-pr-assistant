import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, type HealthCheckResult } from '@nestjs/terminus';
import { Public } from '@/auth/decorators/public.decorator.js';

@Public()
@Controller('health')
export class HealthController {
	constructor(private readonly health: HealthCheckService) {}

	@Get()
	@HealthCheck()
	check(): Promise<HealthCheckResult> {
		return this.health.check([]);
	}
}
