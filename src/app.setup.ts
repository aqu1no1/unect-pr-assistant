import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { raw } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { METRICS_ROUTE } from './metrics/metrics.controller.js';
import { GITHUB_WEBHOOK_BODY_LIMIT, GITHUB_WEBHOOK_ROUTE } from './webhooks/github-webhook.constants.js';

export const GLOBAL_PREFIX = 'api';

export const JSON_BODY_LIMIT = '1mb';

export const TRUSTED_PROXY_HOPS = 1;

export const API_CONTENT_SECURITY_POLICY = {
	useDefaults: false,
	directives: {
		defaultSrc: ["'none'"],
		baseUri: ["'none'"],
		formAction: ["'self'"],
		frameAncestors: ["'none'"],
	},
};

export function configureApp(app: NestExpressApplication): void {
	app.useLogger(app.get(Logger));
	app.disable('x-powered-by');
	app.set('trust proxy', TRUSTED_PROXY_HOPS);
	app.use(helmet({ contentSecurityPolicy: API_CONTENT_SECURITY_POLICY, referrerPolicy: { policy: 'no-referrer' } }));
	app.use(`/${GITHUB_WEBHOOK_ROUTE}`, raw({ type: 'application/json', limit: GITHUB_WEBHOOK_BODY_LIMIT }));
	app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
	app.setGlobalPrefix(GLOBAL_PREFIX, {
		exclude: ['health', 'health/live', 'health/ready', METRICS_ROUTE, GITHUB_WEBHOOK_ROUTE],
	});
	app.useGlobalPipes(
		new ValidationPipe({
			whitelist: true,
			forbidNonWhitelisted: true,
			transform: true,
		}),
	);
	app.enableShutdownHooks();
}
