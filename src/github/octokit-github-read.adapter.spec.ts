import { inspect } from 'node:util';
import { GithubError, GithubErrorKind } from './github.error.js';
import { OctokitGithubReadAdapter } from './octokit-github-read.adapter.js';
import { createTestAdapter, fixture, INSTALLATION_TOKEN } from './testing/fake-github.js';

const repository = { owner: 'acme', name: 'api' };
const SHA = 'a'.repeat(40);

async function captureError(action: Promise<unknown>): Promise<GithubError> {
	const error: unknown = await action.then(
		() => undefined,
		(reason: unknown) => reason,
	);
	if (!(error instanceof GithubError)) {
		throw new Error(`Esperava GithubError, recebeu ${String(error)}`);
	}
	return error;
}

describe('OctokitGithubReadAdapter (contrato)', () => {
	describe('autenticação', () => {
		it('usa o token de instalação e só pede um novo token enquanto o atual vale', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7', { body: fixture('pull') });

			await adapter.getPullRequest(repository, 7);
			await adapter.getPullRequest(repository, 7);

			const tokenRequests = github.requests.filter((request) => request.url.pathname.endsWith('/access_tokens'));
			expect(tokenRequests).toHaveLength(1);
			expect(tokenRequests[0].headers.get('authorization')).toMatch(/^bearer /);
			for (const request of github.apiRequests()) {
				expect(request.headers.get('authorization')).toBe(`token ${INSTALLATION_TOKEN}`);
				expect(request.headers.get('user-agent')).toContain('unect-pr-assistant');
			}
		});
	});

	describe('listOpenPullRequests', () => {
		it('pede só PRs abertos e segue a paginação até o fim', async () => {
			const { adapter, github } = createTestAdapter();
			const path = '/repos/acme/api/pulls';
			github
				.on('GET', `${path}?state=open&per_page=100`, {
					body: fixture('pulls-page-1'),
					headers: { link: github.link(`${path}?state=open&per_page=100`, 2) },
				})
				.on('GET', `${path}?state=open&per_page=100&page=2`, { body: fixture('pulls-page-2') });

			const pulls = await adapter.listOpenPullRequests(repository);

			expect(pulls.map((pull) => pull.number)).toEqual([1, 2, 3]);
			expect(github.apiRequests()).toHaveLength(2);
		});

		it('converte para o formato do domínio, com IDs do GitHub como string', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls', { body: fixture('pulls-page-2') });

			const [pull] = await adapter.listOpenPullRequests(repository);

			expect(pull).toEqual({
				number: 3,
				title: 'Remove código morto',
				state: 'open',
				draft: false,
				merged: false,
				author: { id: '9007199254740991', login: 'bot-grande' },
				headSha: expect.stringMatching(/^[0-9a-f]{40}$/),
				baseRef: 'main',
				createdAt: new Date('2026-12-01T12:00:00Z'),
				updatedAt: new Date('2026-12-02T12:00:00Z'),
				closedAt: null,
				mergedAt: null,
			});
			expect(pull).not.toHaveProperty('body');
		});
	});

	describe('getPullRequest', () => {
		it('mantém mergeable desconhecido como null', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7', { body: fixture('pull') });

			const pull = await adapter.getPullRequest(repository, 7);

			expect(pull).toMatchObject({ number: 7, mergeable: null, mergeableState: 'unknown', merged: false });
			expect(JSON.stringify(pull)).not.toContain('Descrição longa');
		});

		it('marca PR mergeado com as datas de fechamento', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/8', { body: fixture('pull-merged') });

			const pull = await adapter.getPullRequest(repository, 8);

			expect(pull).toMatchObject({
				state: 'closed',
				merged: true,
				mergedAt: new Date('2026-12-03T10:00:00Z'),
				closedAt: new Date('2026-12-03T10:00:00Z'),
			});
		});
	});

	describe('listReviews', () => {
		it('lista reviews sem guardar o texto dos comentários', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7/reviews', { body: fixture('reviews') });

			const reviews = await adapter.listReviews(repository, 7);

			expect(reviews).toEqual([
				{
					id: '80',
					reviewer: { id: '42', login: 'revisora' },
					state: 'CHANGES_REQUESTED',
					commitId: 'a'.repeat(40),
					submittedAt: new Date('2026-12-02T09:00:00Z'),
				},
				{
					id: '81',
					reviewer: { id: '43', login: 'revisor' },
					state: 'APPROVED',
					commitId: 'b'.repeat(40),
					submittedAt: new Date('2026-12-02T10:00:00Z'),
				},
				{
					id: '82',
					reviewer: null,
					state: 'COMMENTED',
					commitId: 'b'.repeat(40),
					submittedAt: new Date('2026-12-02T11:00:00Z'),
				},
			]);
			expect(JSON.stringify(reviews)).not.toContain('sigiloso');
		});
	});

	describe('listRequestedReviewers', () => {
		it('separa pessoas e times pedidos', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7/requested_reviewers', { body: fixture('requested-reviewers') });

			await expect(adapter.listRequestedReviewers(repository, 7)).resolves.toEqual({
				users: [{ id: '43', login: 'revisor' }],
				teams: [{ id: '7001', slug: 'backend' }],
			});
		});
	});

	describe('getCommitChecks', () => {
		it('junta check runs paginados e status do commit, sem a saída dos checks', async () => {
			const { adapter, github } = createTestAdapter();
			const checksPath = `/repos/acme/api/commits/${SHA}/check-runs`;
			github
				.on('GET', `${checksPath}?per_page=100`, {
					body: fixture('check-runs-page-1'),
					headers: { link: github.link(`${checksPath}?per_page=100`, 2) },
				})
				.on('GET', `${checksPath}?per_page=100&page=2`, { body: fixture('check-runs-page-2') })
				.on('GET', `/repos/acme/api/commits/${SHA}/status`, { body: fixture('combined-status') });

			const checks = await adapter.getCommitChecks(repository, SHA);

			expect(checks).toEqual({
				sha: SHA,
				checkRuns: [
					{ name: 'lint', status: 'completed', conclusion: 'success' },
					{ name: 'test', status: 'completed', conclusion: 'failure' },
					{ name: 'build', status: 'in_progress', conclusion: null },
				],
				statuses: [
					{ context: 'preview', state: 'success' },
					{ context: 'ci/legacy', state: 'pending' },
				],
			});
			expect(JSON.stringify(checks)).not.toContain('Log de CI');
		});
	});

	describe('getBranchRules', () => {
		it('não consulta o GitHub enquanto a leitura de regras estiver desligada', async () => {
			const { adapter, github } = createTestAdapter({ readBranchRules: false });

			await expect(adapter.getBranchRules(repository, 'main')).resolves.toBeNull();
			expect(github.requests).toHaveLength(0);
		});

		it('resume aprovações e checks obrigatórios quando ligada', async () => {
			const { adapter, github } = createTestAdapter({ readBranchRules: true });
			github.on('GET', '/repos/acme/api/rules/branches/main', { body: fixture('branch-rules') });

			await expect(adapter.getBranchRules(repository, 'main')).resolves.toEqual({
				requiredApprovingReviewCount: 2,
				requiredStatusChecks: ['lint', 'test'],
				mergeQueue: false,
			});
		});

		it.each([403, 404])('devolve null quando o GitHub responde %i', async (status) => {
			const { adapter, github } = createTestAdapter({ readBranchRules: true });
			github.on('GET', '/repos/acme/api/rules/branches/main', { status, body: { message: 'negado' } });

			await expect(adapter.getBranchRules(repository, 'main')).resolves.toBeNull();
		});
	});

	describe('erros', () => {
		it.each([
			[404, GithubErrorKind.NOT_FOUND],
			[403, GithubErrorKind.FORBIDDEN],
			[422, GithubErrorKind.UNEXPECTED],
		])('normaliza %i como %s sem tentar de novo', async (status, kind) => {
			const { adapter, github, sleeps } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7', { status, body: { message: 'falhou' } });

			const error = await captureError(adapter.getPullRequest(repository, 7));

			expect(error).toMatchObject({ kind, status, route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}' });
			expect(github.apiRequests()).toHaveLength(1);
			expect(sleeps).toEqual([]);
		});
	});

	describe('rate limit e retentativas', () => {
		it('espera o Retry-After de um 429 e tenta de novo', async () => {
			const { adapter, github, sleeps } = createTestAdapter();
			github.on(
				'GET',
				'/repos/acme/api/pulls/7',
				{ status: 429, headers: { 'retry-after': '2' } },
				{ body: fixture('pull') },
			);

			await expect(adapter.getPullRequest(repository, 7)).resolves.toMatchObject({ number: 7 });
			expect(sleeps).toEqual([2000]);
		});

		it('espera o reset do limite quando um 403 avisa que a cota acabou', async () => {
			const now = Date.UTC(2026, 11, 17, 12, 0, 0);
			const { adapter, github, sleeps } = createTestAdapter({ now });
			github.on(
				'GET',
				'/repos/acme/api/pulls/7',
				{
					status: 403,
					headers: {
						'x-ratelimit-limit': '5000',
						'x-ratelimit-remaining': '0',
						'x-ratelimit-reset': String(now / 1000 + 5),
					},
				},
				{ body: fixture('pull') },
			);

			await adapter.getPullRequest(repository, 7);

			expect(sleeps).toEqual([5000]);
		});

		it('desiste depois do limite de tentativas e informa o tipo do erro', async () => {
			const { adapter, github, sleeps } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7', { status: 429, headers: { 'retry-after': '1' } });

			const error = await captureError(adapter.getPullRequest(repository, 7));

			expect(error).toMatchObject({ kind: GithubErrorKind.RATE_LIMITED, status: 429, retryAfterSeconds: 1 });
			expect(github.apiRequests()).toHaveLength(4);
			expect(sleeps).toEqual([1000, 1000, 1000]);
		});

		it('não espera dentro do processo quando o GitHub pede mais de um minuto', async () => {
			const { adapter, github, sleeps } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7', { status: 403, headers: { 'retry-after': '3600' } });

			const error = await captureError(adapter.getPullRequest(repository, 7));

			expect(error).toMatchObject({ kind: GithubErrorKind.RATE_LIMITED, retryAfterSeconds: 3600 });
			expect(github.apiRequests()).toHaveLength(1);
			expect(sleeps).toEqual([]);
		});

		it('tenta de novo com backoff exponencial quando o GitHub está indisponível', async () => {
			const { adapter, github, sleeps } = createTestAdapter();
			github.on(
				'GET',
				'/repos/acme/api/pulls/7',
				{ status: 502 },
				{ status: 503 },
				{ status: 504 },
				{ status: 503 },
			);

			const error = await captureError(adapter.getPullRequest(repository, 7));

			expect(error.kind).toBe(GithubErrorKind.UNAVAILABLE);
			expect(sleeps).toEqual([500, 1000, 2000]);
		});

		it('guarda o último rate limit informado pelo GitHub', async () => {
			const { adapter, github } = createTestAdapter();
			github.on('GET', '/repos/acme/api/pulls/7', {
				body: fixture('pull'),
				headers: {
					'x-ratelimit-limit': '5000',
					'x-ratelimit-remaining': '4321',
					'x-ratelimit-reset': '1797600000',
				},
			});

			expect(adapter.lastRateLimit()).toBeNull();
			await adapter.getPullRequest(repository, 7);

			expect(adapter.lastRateLimit()).toEqual({
				limit: 5000,
				remaining: 4321,
				resetAt: new Date(1797600000 * 1000),
			});
		});
	});

	describe('ETag', () => {
		it('reenvia o ETag e reaproveita a resposta guardada quando o GitHub responde 304', async () => {
			const { adapter, github } = createTestAdapter();
			github.on(
				'GET',
				'/repos/acme/api/pulls/7',
				{ body: fixture('pull'), headers: { etag: '"v1"' } },
				{ status: 304, headers: { etag: '"v1"' } },
			);

			const first = await adapter.getPullRequest(repository, 7);
			const second = await adapter.getPullRequest(repository, 7);

			const [firstRequest, secondRequest] = github.apiRequests();
			expect(firstRequest.headers.get('if-none-match')).toBeNull();
			expect(secondRequest.headers.get('if-none-match')).toBe('"v1"');
			expect(second).toEqual(first);
		});
	});

	describe('segurança', () => {
		it('não escreve token nem chave privada em logs e erros', async () => {
			const { adapter, github, logs, privateKey } = createTestAdapter();
			github
				.on(
					'GET',
					'/repos/acme/api/pulls/7',
					{ status: 502 },
					{ status: 502 },
					{ status: 502 },
					{ status: 502 },
				)
				.on('GET', '/repos/acme/api/pulls/8', { status: 403, body: { message: 'Resource not accessible' } });

			const errors = [
				await captureError(adapter.getPullRequest(repository, 7)),
				await captureError(adapter.getPullRequest(repository, 8)),
			];

			const output = [
				JSON.stringify(logs),
				...errors.flatMap((error) => [String(error), JSON.stringify(error), inspect(error, { depth: 10 })]),
			].join('\n');
			const keyBody = privateKey.split('\n').filter((line) => line.length > 0 && !line.startsWith('-----'));

			expect(logs.length).toBeGreaterThan(0);
			expect(output).not.toContain(INSTALLATION_TOKEN);
			for (const line of keyBody) {
				expect(output).not.toContain(line);
			}
		});

		it('só expõe métodos de leitura', () => {
			const methods = Object.getOwnPropertyNames(OctokitGithubReadAdapter.prototype).filter(
				(name) => name !== 'constructor',
			);

			expect(methods.toSorted()).toEqual([
				'getBranchRules',
				'getCommitChecks',
				'getPullRequest',
				'lastRateLimit',
				'listOpenPullRequests',
				'listRequestedReviewers',
				'listReviews',
			]);
		});
	});
});
