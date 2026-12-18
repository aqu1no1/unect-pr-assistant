import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGithubClient, type GithubLogger } from '@/github/github-client.js';
import { OctokitGithubReadAdapter, RateLimitTracker } from '@/github/octokit-github-read.adapter.js';

export const INSTALLATION_ID = 123;
export const INSTALLATION_TOKEN = 'installation-token-used-only-in-tests';
const BASE_URL = 'https://api.github.test';
const NULL_BODY_STATUSES = new Set([204, 304]);

export interface Reply {
	status?: number;
	body?: unknown;
	headers?: Record<string, string>;
}

export interface RecordedRequest {
	method: string;
	url: URL;
	headers: Headers;
}

export interface LoggedLine {
	message: string;
	fields: Record<string, unknown>;
}

export function fixture(name: string): unknown {
	return JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8'));
}

export function generatePrivateKey(): string {
	return generateKeyPairSync('rsa', { modulusLength: 2048 })
		.privateKey.export({ type: 'pkcs8', format: 'pem' })
		.toString();
}

export class FakeGithub {
	readonly requests: RecordedRequest[] = [];
	private readonly routes = new Map<string, Reply[]>();
	private readonly hanging = new Set<string>();

	constructor() {
		this.on('POST', `/app/installations/${INSTALLATION_ID}/access_tokens`, {
			status: 201,
			body: {
				token: INSTALLATION_TOKEN,
				expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
				permissions: { pull_requests: 'read', checks: 'read', statuses: 'read', metadata: 'read' },
				repository_selection: 'selected',
			},
		});
	}

	on(method: string, path: string, ...replies: Reply[]): this {
		this.routes.set(`${method} ${path}`, replies);
		return this;
	}

	hang(method: string, path: string): this {
		this.hanging.add(`${method} ${path}`);
		return this;
	}

	link(path: string, page: number): string {
		return `<${BASE_URL}${path}&page=${page}>; rel="next"`;
	}

	apiRequests(): RecordedRequest[] {
		return this.requests.filter((request) => !request.url.pathname.startsWith('/app/'));
	}

	readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const request = new Request(input, init);
		const url = new URL(request.url);
		this.requests.push({ method: request.method, url, headers: request.headers });

		if (this.hanging.has(`${request.method} ${url.pathname}`)) {
			const signal = init?.signal ?? request.signal;
			return new Promise<Response>((_resolve, reject) => {
				signal.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
		}

		const replies =
			this.routes.get(`${request.method} ${url.pathname}${url.search}`) ??
			this.routes.get(`${request.method} ${url.pathname}`);
		if (replies === undefined || replies.length === 0) {
			return Response.json({ message: 'Not Found' }, { status: 404 });
		}

		const reply = replies.length > 1 ? (replies.shift() ?? {}) : replies[0];
		const status = reply.status ?? 200;
		const headers = { 'content-type': 'application/json; charset=utf-8', ...reply.headers };
		const body = NULL_BODY_STATUSES.has(status) ? null : JSON.stringify(reply.body ?? {});
		const response = new Response(body, { status, headers });
		Object.defineProperty(response, 'url', { value: request.url });
		return response;
	};
}

export interface TestAdapter {
	adapter: OctokitGithubReadAdapter;
	github: FakeGithub;
	logs: LoggedLine[];
	sleeps: number[];
	privateKey: string;
}

const PRIVATE_KEY = generatePrivateKey();

export function createTestAdapter(
	options: { readBranchRules?: boolean; now?: number; requestTimeoutMs?: number } = {},
): TestAdapter {
	const github = new FakeGithub();
	const logs: LoggedLine[] = [];
	const sleeps: number[] = [];
	const logger: GithubLogger = { warn: (message, fields) => logs.push({ message, fields }) };
	const rateLimit = new RateLimitTracker();
	const now = options.now ?? Date.now();

	const octokit = createGithubClient(
		{
			appId: 1,
			installationId: INSTALLATION_ID,
			privateKey: PRIVATE_KEY,
			baseUrl: BASE_URL,
			requestTimeoutMs: options.requestTimeoutMs ?? 10000,
		},
		{
			logger,
			sleep: async (ms) => {
				sleeps.push(ms);
			},
			now: () => now,
			random: () => 0,
			onResponseHeaders: (headers) => rateLimit.update(headers),
			fetch: github.fetch,
		},
	);

	return {
		adapter: new OctokitGithubReadAdapter(
			octokit,
			{ readBranchRules: options.readBranchRules ?? false },
			rateLimit,
		),
		github,
		logs,
		sleeps,
		privateKey: PRIVATE_KEY,
	};
}
