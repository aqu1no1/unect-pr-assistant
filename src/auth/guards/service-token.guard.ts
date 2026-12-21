import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { EnvironmentVariables } from '@/config/env.validation.js';

const BEARER_PREFIX = 'Bearer ';

function digest(value: string): Buffer {
	return createHash('sha256').update(value).digest();
}

@Injectable()
export class ServiceTokenGuard implements CanActivate {
	constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

	canActivate(context: ExecutionContext): boolean {
		const header = context.switchToHttp().getRequest<Request>().get('authorization') ?? '';
		const expected = this.config.get('BOT_BACKEND_SERVICE_TOKEN', { infer: true });
		if (
			!header.startsWith(BEARER_PREFIX) ||
			!timingSafeEqual(digest(header.slice(BEARER_PREFIX.length)), digest(expected))
		) {
			throw new UnauthorizedException();
		}
		return true;
	}
}
