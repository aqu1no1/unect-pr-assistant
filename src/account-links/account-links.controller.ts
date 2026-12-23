import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Post,
	Query,
	Res,
	UseGuards,
} from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '@/auth/decorators/public.decorator.js';
import { ServiceTokenGuard } from '@/auth/guards/service-token.guard.js';
import { ACCOUNT_LINKS_ROUTE } from './account-links.constants.js';
import { AccountLinksService, type AccountLinkStart } from './account-links.service.js';
import { TelegramUserDto } from './dto/telegram-user.dto.js';
import { ACCOUNT_LINK_RATE_LIMIT, onlyRateLimit } from '@/rate-limit/rate-limits.js';
import { TelegramUserThrottlerGuard } from './guards/telegram-user-throttler.guard.js';
import { LINK_PAGE_HEADERS, renderLinkPage, type LinkOutcome } from './link-page.js';

function sendPage(response: Response, outcome: LinkOutcome): void {
	response
		.status(outcome.status === 'refused' ? HttpStatus.BAD_REQUEST : HttpStatus.OK)
		.set(LINK_PAGE_HEADERS)
		.type('html')
		.send(renderLinkPage(outcome));
}

@Public()
@SkipThrottle(onlyRateLimit(ACCOUNT_LINK_RATE_LIMIT.name))
@Controller(ACCOUNT_LINKS_ROUTE)
export class AccountLinksController {
	constructor(private readonly accountLinks: AccountLinksService) {}

	@Post()
	@UseGuards(ServiceTokenGuard, TelegramUserThrottlerGuard)
	start(@Body() { telegramUserId }: TelegramUserDto): Promise<AccountLinkStart> {
		return this.accountLinks.start(telegramUserId);
	}

	@Delete(':telegramUserId')
	@HttpCode(HttpStatus.NO_CONTENT)
	@UseGuards(ServiceTokenGuard, TelegramUserThrottlerGuard)
	unlink(@Param() { telegramUserId }: TelegramUserDto): Promise<void> {
		return this.accountLinks.unlink(telegramUserId);
	}

	@Get('callback')
	@UseGuards(ThrottlerGuard)
	async callback(
		@Query('state') state: unknown,
		@Query('code') code: unknown,
		@Res() response: Response,
	): Promise<void> {
		sendPage(response, await this.accountLinks.identify({ state, code }));
	}

	@Post('confirm')
	@UseGuards(ThrottlerGuard)
	async confirm(@Body('token') token: unknown, @Res() response: Response): Promise<void> {
		sendPage(response, await this.accountLinks.confirm(token));
	}
}
