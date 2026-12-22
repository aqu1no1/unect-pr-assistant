import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { matchesBearerToken } from '@/auth/service-token.js';
import type { EnvironmentVariables } from '@/config/env.validation.js';

@Injectable()
export class ServiceTokenGuard implements CanActivate {
	constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

	canActivate(context: ExecutionContext): boolean {
		const header = context.switchToHttp().getRequest<Request>().get('authorization');
		if (!matchesBearerToken(header, this.config.get('BOT_BACKEND_SERVICE_TOKEN', { infer: true }))) {
			throw new UnauthorizedException();
		}
		return true;
	}
}
