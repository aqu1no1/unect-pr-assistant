import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { TELEGRAM_USER_ID } from '@/account-links/dto/telegram-user.dto.js';

function telegramUserIdOf(source: unknown): string | null {
	if (typeof source !== 'object' || source === null || !('telegramUserId' in source)) {
		return null;
	}
	const { telegramUserId } = source;
	return typeof telegramUserId === 'string' && TELEGRAM_USER_ID.test(telegramUserId) ? telegramUserId : null;
}

@Injectable()
export class TelegramUserThrottlerGuard extends ThrottlerGuard {
	protected override async getTracker(request: Record<string, unknown>): Promise<string> {
		const id = telegramUserIdOf(request.params) ?? telegramUserIdOf(request.body);
		return id === null ? super.getTracker(request) : `telegram-${id}`;
	}
}
