import { createAppAuth } from '@octokit/auth-app';
import { RequestError } from '@octokit/request-error';
import { Octokit } from '@octokit/rest';
import { EtagCache } from './etag-cache.js';
import { GithubError, type GithubErrorKind } from './github.error.js';
import {
	classifyFailure,
	decideRetry,
	isRateLimited,
	rateLimitWaitMs,
	type ResponseHeaders,
} from './request-policy.js';

export const GITHUB_API_URL = 'https://api.github.com';

export const GITHUB_REQUEST_TIMEOUT_MS = 10_000;

export const ETAG_CACHE_SIZE = 500;
export const USER_AGENT = 'unect-pr-assistant';

export interface GithubAppCredentials {
	appId: number;
	installationId: number;
	privateKey: string;
	baseUrl: string;
	requestTimeoutMs: number;
}

export interface GithubLogger {
	warn(message: string, fields: Record<string, unknown>): void;
}

export interface GithubClientDependencies {
	logger: GithubLogger;
	sleep: (ms: number) => Promise<void>;
	now: () => number;
	random: () => number;
	onResponseHeaders: (headers: ResponseHeaders) => void;
	onFailure?: (kind: GithubErrorKind) => void;
	fetch?: typeof globalThis.fetch;
}

function noop(): void {}

interface Failure {
	status: number | null;
	headers: ResponseHeaders;
	message: string;
}

function messageOf(data: unknown): string {
	if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') {
		return data.message;
	}
	return '';
}

function failureOf(error: unknown): Failure | null {
	if (!(error instanceof RequestError)) {
		return null;
	}
	return { status: error.status, headers: error.response?.headers ?? {}, message: messageOf(error.response?.data) };
}

export function createGithubClient(credentials: GithubAppCredentials, deps: GithubClientDependencies): Octokit {
	const octokit = new Octokit({
		authStrategy: createAppAuth,
		auth: {
			appId: credentials.appId,
			privateKey: credentials.privateKey,
			installationId: credentials.installationId,
		},
		baseUrl: credentials.baseUrl,
		userAgent: USER_AGENT,
		request: deps.fetch === undefined ? {} : { fetch: deps.fetch },
		log: {
			debug: noop,
			info: noop,
			warn: (message: string) => deps.logger.warn('Aviso do cliente GitHub', { detail: message }),
			error: (message: string) => deps.logger.warn('Erro do cliente GitHub', { detail: message }),
		},
	});

	const etags = new EtagCache(ETAG_CACHE_SIZE);

	octokit.hook.wrap('request', async (request, options) => {
		const route = `${options.method} ${options.url}`;
		const cacheKey = options.method === 'GET' ? octokit.request.endpoint.parse(options).url : null;
		const cached = cacheKey === null ? undefined : etags.get(cacheKey);
		if (cached !== undefined) {
			options.headers['if-none-match'] = cached.etag;
		}

		for (let attempt = 1; ; attempt++) {
			options.request = { ...options.request, signal: AbortSignal.timeout(credentials.requestTimeoutMs) };
			try {
				const response = await request(options);
				deps.onResponseHeaders(response.headers);
				const etag = response.headers.etag;
				if (cacheKey !== null && typeof etag === 'string') {
					etags.set(cacheKey, {
						etag,
						status: response.status,
						url: response.url,
						headers: response.headers,
						data: structuredClone(response.data),
					});
				}
				return response;
			} catch (error) {
				const failure = failureOf(error);
				if (failure === null) {
					throw error;
				}
				deps.onResponseHeaders(failure.headers);

				if (failure.status === 304 && cached !== undefined) {
					return {
						status: cached.status,
						url: cached.url,
						headers: cached.headers,
						data: structuredClone(cached.data),
					};
				}

				const decision = decideRetry({ ...failure, attempt, now: deps.now(), random: deps.random });
				if (!decision.retry) {
					const wait = isRateLimited(failure.status, failure.headers, failure.message)
						? rateLimitWaitMs(failure.headers, deps.now(), failure.message)
						: null;
					const kind = classifyFailure(failure.status, failure.headers, failure.message);
					deps.onFailure?.(kind);
					throw new GithubError({
						kind,
						route,
						status: failure.status,
						retryAfterSeconds: wait === null ? null : Math.ceil(wait / 1000),
					});
				}

				deps.logger.warn('Nova tentativa de requisição ao GitHub', {
					route,
					status: failure.status,
					attempt,
					delayMs: decision.delayMs,
				});
				await deps.sleep(decision.delayMs);
			}
		}
	});

	return octokit;
}
