import { GithubErrorKind } from './github.error.js';

export const MAX_ATTEMPTS = 4;
export const BASE_DELAY_MS = 500;
export const MAX_WAIT_MS = 60_000;
export const SECONDARY_RATE_LIMIT_WAIT_MS = 60_000;

const SECONDARY_RATE_LIMIT_MESSAGE = /secondary rate limit/i;

const RETRYABLE_SERVER_STATUSES = new Set([500, 502, 503, 504]);

export type ResponseHeaders = Record<string, string | number | undefined>;

export interface FailedAttempt {
	status: number | null;
	headers: ResponseHeaders;
	message?: string;
	attempt: number;
	now: number;
	random: () => number;
}

export type RetryDecision = { retry: true; delayMs: number } | { retry: false };

function header(headers: ResponseHeaders, name: string): string | undefined {
	const value = headers[name];
	return value === undefined ? undefined : String(value);
}

function toNumber(value: string | undefined): number | null {
	if (value === undefined) {
		return null;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
}

function isSecondaryRateLimit(status: number | null, message: string): boolean {
	return (status === 403 || status === 429) && SECONDARY_RATE_LIMIT_MESSAGE.test(message);
}

function hasRateLimitHeaders(headers: ResponseHeaders): boolean {
	return header(headers, 'retry-after') !== undefined || header(headers, 'x-ratelimit-remaining') === '0';
}

export function isRateLimited(status: number | null, headers: ResponseHeaders, message = ''): boolean {
	if (status === 429) {
		return true;
	}
	return status === 403 && (hasRateLimitHeaders(headers) || isSecondaryRateLimit(status, message));
}

export function rateLimitWaitMs(headers: ResponseHeaders, now: number, message = ''): number | null {
	const retryAfter = toNumber(header(headers, 'retry-after'));
	if (retryAfter !== null) {
		return Math.max(retryAfter, 0) * 1000;
	}
	const reset = toNumber(header(headers, 'x-ratelimit-reset'));
	if (header(headers, 'x-ratelimit-remaining') === '0' && reset !== null) {
		return Math.max(reset * 1000 - now, 0);
	}
	if (SECONDARY_RATE_LIMIT_MESSAGE.test(message)) {
		return SECONDARY_RATE_LIMIT_WAIT_MS;
	}
	return null;
}

export function backoffMs(attempt: number, random: () => number): number {
	const exponential = BASE_DELAY_MS * 2 ** (attempt - 1);
	return exponential + Math.floor(random() * exponential);
}

export function decideRetry({ status, headers, message = '', attempt, now, random }: FailedAttempt): RetryDecision {
	if (attempt >= MAX_ATTEMPTS) {
		return { retry: false };
	}

	if (isSecondaryRateLimit(status, message) && !hasRateLimitHeaders(headers)) {
		return { retry: false };
	}

	if (isRateLimited(status, headers, message)) {
		const wait = rateLimitWaitMs(headers, now, message) ?? backoffMs(attempt, random);
		if (wait > MAX_WAIT_MS) {
			return { retry: false };
		}
		return { retry: true, delayMs: wait + Math.floor(random() * BASE_DELAY_MS) };
	}

	if (status === null || RETRYABLE_SERVER_STATUSES.has(status)) {
		return { retry: true, delayMs: backoffMs(attempt, random) };
	}

	return { retry: false };
}

export function classifyFailure(status: number | null, headers: ResponseHeaders, message = ''): GithubErrorKind {
	if (isRateLimited(status, headers, message)) {
		return GithubErrorKind.RATE_LIMITED;
	}
	if (status === null || status >= 500) {
		return GithubErrorKind.UNAVAILABLE;
	}
	if (status === 404) {
		return GithubErrorKind.NOT_FOUND;
	}
	if (status === 401 || status === 403) {
		return GithubErrorKind.FORBIDDEN;
	}
	return GithubErrorKind.UNEXPECTED;
}
