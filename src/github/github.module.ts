import { setTimeout as sleep } from 'node:timers/promises';
import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { createGithubClient } from './github-client.js';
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
						baseUrl: config.get('GITHUB_API_URL', { infer: true }),
						requestTimeoutMs: config.get('GITHUB_REQUEST_TIMEOUT_MS', { infer: true }),
					},
					{
						logger: { warn: (message, fields) => logger.warn(fields, message) },
						sleep: async (ms) => {
							await sleep(ms);
						},
						now: Date.now,
						random: Math.random,
						onResponseHeaders: (headers) => rateLimit.update(headers),
					},
				);
				return new OctokitGithubReadAdapter(
					octokit,
					{ readBranchRules: config.get('GITHUB_READ_BRANCH_RULES', { infer: true }) },
					rateLimit,
				);
			},
		},
	],
	exports: [GITHUB_READ_PORT],
})
export class GithubModule {}
