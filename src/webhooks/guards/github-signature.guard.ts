import { Injectable, Logger, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { readDeliveryHeaders } from '@/webhooks/github-delivery.js';
import { isValidGithubSignature } from '@/webhooks/github-signature.js';

@Injectable()
export class GithubSignatureGuard implements CanActivate {
	private readonly logger = new Logger(GithubSignatureGuard.name);

	constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {}

	canActivate(context: ExecutionContext): boolean {
		const request = context.switchToHttp().getRequest<Request>();
		const body: unknown = request.body;
		const secret = this.config.get('GITHUB_WEBHOOK_SECRET', { infer: true });
		if (!Buffer.isBuffer(body) || !isValidGithubSignature(body, request.get('x-hub-signature-256'), secret)) {
			this.logger.warn(readDeliveryHeaders(request), 'Webhook do GitHub com assinatura inválida');
			throw new UnauthorizedException();
		}
		return true;
	}
}
