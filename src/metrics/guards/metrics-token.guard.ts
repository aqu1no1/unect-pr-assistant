import {
	Injectable,
	NotFoundException,
	UnauthorizedException,
	type CanActivate,
	type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { matchesBearerToken } from '@/auth/service-token.js';
import type { EnvironmentVariables } from '@/config/env.validation.js';

@Injectable()
export class MetricsTokenGuard implements CanActivate {
	constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

	canActivate(context: ExecutionContext): boolean {
		const expected = this.config.get('METRICS_TOKEN', { infer: true });
		if (expected === undefined) {
			throw new NotFoundException();
		}
		if (!matchesBearerToken(context.switchToHttp().getRequest<Request>().get('authorization'), expected)) {
			throw new UnauthorizedException();
		}
		return true;
	}
}
