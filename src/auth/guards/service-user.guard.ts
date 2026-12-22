import { Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { AuthenticatedRequest } from '@/auth/authenticated-user.js';
import { IS_PUBLIC } from '@/auth/decorators/public.decorator.js';
import { matchesBearerToken } from '@/auth/service-token.js';
import { TELEGRAM_USER_HEADER, TELEGRAM_USER_ID } from '@/auth/telegram-user-id.js';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { User } from '@/users/entities/user.entity.js';

@Injectable()
export class ServiceUserGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly config: ConfigService<EnvironmentVariables, true>,
		@InjectDataSource() private readonly dataSource: DataSource,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const targets = [context.getHandler(), context.getClass()];
		if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets) === true) {
			return true;
		}
		const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
		const authorization = request.get('authorization');
		if (authorization === undefined) {
			return true;
		}
		if (!matchesBearerToken(authorization, this.config.get('BOT_BACKEND_SERVICE_TOKEN', { infer: true }))) {
			throw new UnauthorizedException();
		}
		const telegramUserId = request.get(TELEGRAM_USER_HEADER) ?? '';
		if (!TELEGRAM_USER_ID.test(telegramUserId)) {
			throw new UnauthorizedException();
		}
		const user = await this.dataSource.getRepository(User).findOne({
			where: { telegramUserId },
			select: { id: true, role: true, status: true },
		});
		if (user === null) {
			throw new UnauthorizedException();
		}
		request.user = { id: user.id, role: user.role, status: user.status };
		return true;
	}
}
