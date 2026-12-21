import { createHash, randomBytes } from 'node:crypto';

const LINK_TOKEN = /^[\w-]{43}$/;

export function createLinkToken(): string {
	return randomBytes(32).toString('base64url');
}

export function hashLinkToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export function isLinkToken(value: unknown): value is string {
	return typeof value === 'string' && LINK_TOKEN.test(value);
}
