import { Matches } from 'class-validator';
import { TELEGRAM_USER_ID } from '@/auth/telegram-user-id.js';

export { TELEGRAM_USER_ID };

export class TelegramUserDto {
	@Matches(TELEGRAM_USER_ID)
	telegramUserId: string;
}
