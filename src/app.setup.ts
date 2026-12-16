import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';

export const GLOBAL_PREFIX = 'api';

export const JSON_BODY_LIMIT = '1mb';

export function configureApp(app: NestExpressApplication): void {
	app.useLogger(app.get(Logger));
	app.disable('x-powered-by');
	app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
	app.setGlobalPrefix(GLOBAL_PREFIX, { exclude: ['health'] });
	app.useGlobalPipes(
		new ValidationPipe({
			whitelist: true,
			forbidNonWhitelisted: true,
			transform: true,
		}),
	);
	app.enableShutdownHooks();
}
