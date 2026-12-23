import { BadRequestException, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '@/auth/decorators/public.decorator.js';
import { GITHUB_WEBHOOK_RATE_LIMIT, onlyRateLimit } from '@/rate-limit/rate-limits.js';
import { readDeliveryHeaders } from './github-delivery.js';
import { GITHUB_WEBHOOK_ROUTE } from './github-webhook.constants.js';
import { GithubWebhookService } from './github-webhook.service.js';
import { GithubSignatureGuard } from './guards/github-signature.guard.js';

function parseJson(body: unknown): unknown {
	try {
		return JSON.parse(String(body));
	} catch {
		throw new BadRequestException();
	}
}

@Public()
@SkipThrottle(onlyRateLimit(GITHUB_WEBHOOK_RATE_LIMIT.name))
@UseGuards(ThrottlerGuard, GithubSignatureGuard)
@Controller(GITHUB_WEBHOOK_ROUTE)
export class GithubWebhookController {
	constructor(private readonly webhooks: GithubWebhookService) {}

	@Post()
	@HttpCode(HttpStatus.ACCEPTED)
	async receive(@Req() request: Request): Promise<void> {
		const { deliveryId, event } = readDeliveryHeaders(request);
		if (deliveryId === null || event === null) {
			throw new BadRequestException();
		}
		await this.webhooks.receive({ deliveryId, event, payload: parseJson(request.body) });
	}
}
