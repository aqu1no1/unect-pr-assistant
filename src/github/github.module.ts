import { setTimeout as sleep } from 'node:timers/promises';
import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { githubRequestFailures } from '@/metrics/counters.js';
import { FetchGithubOauthAdapter } from './fetch-github-oauth.adapter.js';
import { createGithubClient, GITHUB_API_URL, GITHUB_REQUEST_TIMEOUT_MS } from './github-client.js';
import { GITHUB_OAUTH_PORT, type GithubOauthPort } from './github-oauth.port.js';
import { GITHUB_READ_PORT, type GithubReadPort } from './github-read.port.js';
import { OctokitGithubReadAdapter, RateLimitTracker } from './octokit-github-read.adapter.js';

@Module({
	providers: [
		{
			provide: GITHUB_READ_PORT,
			inject: [ConfigService],
			useFactory: (config: ConfigService<EnvironmentVariables, true>): GithubReadPort => {
				const logger = new Logger('GithubClient');
				const rateLimit = new RateLimitTracker();
				const octokit = createGithubClient(
					{
						appId: config.get('GITHUB_APP_ID', { infer: true }),
						installationId: config.get('GITHUB_APP_INSTALLATION_ID', { infer: true }),
						privateKey: config.get('GITHUB_APP_PRIVATE_KEY', { infer: true }),
						baseUrl: GITHUB_API_URL,
						requestTimeoutMs: GITHUB_REQUEST_TIMEOUT_MS,
					},
					{
						logger: { warn: (message, fields) => logger.warn(fields, message) },
						sleep: async (ms) => {
							await sleep(ms);
						},
						now: Date.now,
						random: Math.random,
						onResponseHeaders: (headers) => rateLimit.update(headers),
						onFailure: (kind) => githubRequestFailures.inc({ kind }),
					},
				);
				return new OctokitGithubReadAdapter(
					octokit,
					{ readBranchRules: config.get('GITHUB_READ_BRANCH_RULES', { infer: true }) },
					rateLimit,
				);
			},
		},
		{
			provide: GITHUB_OAUTH_PORT,
			inject: [ConfigService],
			useFactory: (config: ConfigService<EnvironmentVariables, true>): GithubOauthPort =>
				new FetchGithubOauthAdapter({
					clientId: config.get('GITHUB_APP_CLIENT_ID', { infer: true }),
					clientSecret: config.get('GITHUB_APP_CLIENT_SECRET', { infer: true }),
				}),
		},
	],
	exports: [GITHUB_READ_PORT, GITHUB_OAUTH_PORT],
})
export class GithubModule {}
