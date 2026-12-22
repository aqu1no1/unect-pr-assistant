import { GITHUB_API_URL, GITHUB_REQUEST_TIMEOUT_MS, USER_AGENT } from './github-client.js';
import type { GithubOauthPort } from './github-oauth.port.js';
import type { GithubUserRef } from './github-read.port.js';
import { GithubError, GithubErrorKind } from './github.error.js';
import { classifyFailure } from './request-policy.js';

export const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
export const GITHUB_ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';

const TOKEN_ROUTE = 'POST /login/oauth/access_token';
const USER_ROUTE = 'GET /user';

export interface GithubOauthCredentials {
	clientId: string;
	clientSecret: string;
}

function oauthError(kind: GithubErrorKind, route: string, status: number | null): GithubError {
	return new GithubError({ kind, route, status, retryAfterSeconds: null });
}

function readAccessToken(data: unknown): string {
	if (
		typeof data === 'object' &&
		data !== null &&
		'access_token' in data &&
		typeof data.access_token === 'string' &&
		data.access_token.length > 0
	) {
		return data.access_token;
	}
	throw oauthError(GithubErrorKind.FORBIDDEN, TOKEN_ROUTE, null);
}

function readAccount(data: unknown): GithubUserRef {
	if (
		typeof data === 'object' &&
		data !== null &&
		'id' in data &&
		typeof data.id === 'number' &&
		'login' in data &&
		typeof data.login === 'string'
	) {
		return { id: String(data.id), login: data.login };
	}
	throw oauthError(GithubErrorKind.UNEXPECTED, USER_ROUTE, null);
}

export class FetchGithubOauthAdapter implements GithubOauthPort {
	constructor(
		private readonly credentials: GithubOauthCredentials,
		private readonly fetch: typeof globalThis.fetch = globalThis.fetch,
	) {}

	authorizationUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
		const url = new URL(GITHUB_AUTHORIZE_URL);
		url.search = new URLSearchParams({
			client_id: this.credentials.clientId,
			redirect_uri: redirectUri,
			state,
			allow_signup: 'false',
			prompt: 'select_account',
		}).toString();
		return url.toString();
	}

	async identify({ code, redirectUri }: { code: string; redirectUri: string }): Promise<GithubUserRef> {
		const grant = await this.request(TOKEN_ROUTE, GITHUB_ACCESS_TOKEN_URL, {
			method: 'POST',
			headers: { accept: 'application/json', 'user-agent': USER_AGENT },
			body: new URLSearchParams({
				client_id: this.credentials.clientId,
				client_secret: this.credentials.clientSecret,
				code,
				redirect_uri: redirectUri,
			}),
		});
		const account = await this.request(USER_ROUTE, `${GITHUB_API_URL}/user`, {
			headers: {
				accept: 'application/vnd.github+json',
				authorization: `Bearer ${readAccessToken(grant)}`,
				'user-agent': USER_AGENT,
			},
		});
		return readAccount(account);
	}

	private async request(route: string, url: string, init: RequestInit): Promise<unknown> {
		const { fetch } = this;
		let response: Response;
		try {
			response = await fetch(url, { ...init, signal: AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS) });
		} catch {
			throw oauthError(GithubErrorKind.UNAVAILABLE, route, null);
		}
		if (!response.ok) {
			throw oauthError(classifyFailure(response.status, {}), route, response.status);
		}
		try {
			return await response.json();
		} catch {
			throw oauthError(GithubErrorKind.UNEXPECTED, route, response.status);
		}
	}
}
