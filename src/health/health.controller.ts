import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { HealthCheckService, type HealthCheckResult, type HealthIndicatorResult } from '@nestjs/terminus';
import { Public } from '@/auth/decorators/public.decorator.js';
import { DependencyHealth } from './dependency-health.js';

export interface HealthResponse {
	status: HealthCheckResult['status'];
	details: Record<string, { status: string }>;
}

function statusesOf(details: HealthIndicatorResult): HealthResponse['details'] {
	return Object.fromEntries(Object.entries(details).map(([key, value]) => [key, { status: value.status }]));
}

function isHealthCheckResult(value: unknown): value is HealthCheckResult {
	return typeof value === 'object' && value !== null && 'status' in value && 'details' in value;
}

@Public()
@Controller('health')
export class HealthController {
	constructor(
		private readonly health: HealthCheckService,
		private readonly dependencies: DependencyHealth,
	) {}

	@Get()
	check(): Promise<HealthResponse> {
		return this.live();
	}

	@Get('live')
	live(): Promise<HealthResponse> {
		return this.run(() => this.health.check([]));
	}

	@Get('ready')
	ready(): Promise<HealthResponse> {
		return this.run(() => this.health.check(this.dependencies.checks()));
	}

	private async run(check: () => Promise<HealthCheckResult>): Promise<HealthResponse> {
		try {
			const result = await check();
			return { status: result.status, details: statusesOf(result.details) };
		} catch (error) {
			const response: unknown = error instanceof ServiceUnavailableException ? error.getResponse() : null;
			if (!isHealthCheckResult(response)) {
				throw error;
			}
			throw new ServiceUnavailableException({ status: response.status, details: statusesOf(response.details) });
		}
	}
}
