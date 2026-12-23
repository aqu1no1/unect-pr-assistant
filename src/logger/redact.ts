export const REDACTED = '[REDACTED]';

export const SENSITIVE_KEYS = new Set(
	[
		'authorization',
		'cookie',
		'set-cookie',
		'token',
		'accessToken',
		'refreshToken',
		'serviceToken',
		'password',
		'secret',
		'clientSecret',
		'webhookSecret',
		'privateKey',
		'signature',
		'x-hub-signature',
		'x-hub-signature-256',
		'x-api-key',
		'payload',
		'body',
	].map((key) => key.toLowerCase()),
);

const MAX_DEPTH = 10;

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function redactValue(value: unknown, depth: number): unknown {
	if (depth > MAX_DEPTH) {
		return REDACTED;
	}
	if (Array.isArray(value)) {
		return value.map((item) => redactValue(item, depth + 1));
	}
	if (!isPlainObject(value)) {
		return value;
	}
	return Object.fromEntries(
		Object.entries(value).map(([key, item]) => [
			key,
			SENSITIVE_KEYS.has(key.toLowerCase()) ? REDACTED : redactValue(item, depth + 1),
		]),
	);
}

export function redactSensitive(object: Record<string, unknown>): Record<string, unknown> {
	const redacted = redactValue(object, 0);
	return isPlainObject(redacted) ? redacted : object;
}
