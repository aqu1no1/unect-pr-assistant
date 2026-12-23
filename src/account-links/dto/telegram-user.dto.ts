import { Matches } from 'class-validator';
import { TELEGRAM_USER_ID } from '@/auth/telegram-user-id.js';

export class TelegramUserDto {
	@Matches(TELEGRAM_USER_ID)
	telegramUserId: string;
}
