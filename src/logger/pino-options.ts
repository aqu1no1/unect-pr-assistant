import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SerializedRequest } from 'pino';
import type { Options } from 'pino-http';
import { Environment } from '@/config/environment.enum.js';
import type { LogLevel } from '@/config/log-level.js';
import { REDACTED, redactSensitive } from './redact.js';

export const REQUEST_ID_HEADER = 'x-request-id';

export const REDACTED_PATHS = [
	'req.headers.authorization',
	'req.headers.cookie',
	'req.headers["x-hub-signature"]',
	'req.headers["x-hub-signature-256"]',
	'req.headers["x-api-key"]',
	'res.headers["set-cookie"]',
	'*.token',
	'*.accessToken',
	'*.refreshToken',
	'*.password',
	'*.secret',
	'*.privateKey',
];

const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

const IGNORED_ROUTES = new Set(['/health', '/health/live', '/health/ready', '/metrics']);

export function resolveRequestId(req: IncomingMessage, res: ServerResponse): string {
	const incoming = req.headers[REQUEST_ID_HEADER];
	const requestId = typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
	res.setHeader(REQUEST_ID_HEADER, requestId);
	return requestId;
}

export function withoutQuery(request: SerializedRequest): SerializedRequest {
	request.url = request.url.split('?', 1)[0];
	request.query = {};
	return request;
}

export function buildPinoHttpOptions(environment: Environment, level: LogLevel): Options {
	return {
		level,
		redact: { paths: REDACTED_PATHS, censor: REDACTED },
		formatters: { log: redactSensitive },
		serializers: { req: withoutQuery },
		genReqId: resolveRequestId,
		autoLogging: { ignore: (req) => IGNORED_ROUTES.has((req.url ?? '').split('?', 1)[0]) },
		transport:
			environment === Environment.DEVELOPMENT
				? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:standard' } }
				: undefined,
	};
}
