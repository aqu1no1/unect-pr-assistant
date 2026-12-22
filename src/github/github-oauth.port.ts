import type { GithubUserRef } from './github-read.port.js';

export const GITHUB_OAUTH_PORT = Symbol('GITHUB_OAUTH_PORT');

export interface GithubOauthPort {
	authorizationUrl(request: { state: string; redirectUri: string }): string;
	identify(grant: { code: string; redirectUri: string }): Promise<GithubUserRef>;
}
