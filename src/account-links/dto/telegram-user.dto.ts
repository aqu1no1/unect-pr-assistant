import { Matches } from 'class-validator';

export const TELEGRAM_USER_ID = /^[1-9]\d{0,17}$/;

export class TelegramUserDto {
	@Matches(TELEGRAM_USER_ID)
	telegramUserId: string;
}
