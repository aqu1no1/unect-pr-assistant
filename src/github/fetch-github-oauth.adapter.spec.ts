import { FetchGithubOauthAdapter, GITHUB_ACCESS_TOKEN_URL } from './fetch-github-oauth.adapter.js';
import { GithubErrorKind } from './github.error.js';

const REDIRECT_URI = 'https://pr.example.com/api/telegram-links/callback';
const GRANT = { code: 'codigo-secreto', redirectUri: REDIRECT_URI };

function setup(...replies: (Response | Error)[]) {
	const fetch = vi.fn<typeof globalThis.fetch>();
	for (const reply of replies) {
		if (reply instanceof Error) {
			fetch.mockRejectedValueOnce(reply);
		} else {
			fetch.mockResolvedValueOnce(reply);
		}
	}
	return {
		fetch,
		adapter: new FetchGithubOauthAdapter({ clientId: 'cliente', clientSecret: 'segredo-oauth' }, fetch),
	};
}

async function failure(action: Promise<unknown>): Promise<unknown> {
	try {
		await action;
	} catch (error) {
		return error;
	}
	throw new Error('a chamada deveria ter falhado');
}

describe('FetchGithubOauthAdapter', () => {
	it('monta o link com state e callback, sem o segredo', () => {
		const url = new URL(setup().adapter.authorizationUrl({ state: 'estado', redirectUri: REDIRECT_URI }));

		expect(url.searchParams.get('client_id')).toBe('cliente');
		expect(url.searchParams.get('state')).toBe('estado');
		expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
		expect(url.toString()).not.toContain('segredo-oauth');
	});

	it('troca o code e devolve só a identidade da pessoa', async () => {
		const { adapter, fetch } = setup(
			Response.json({ access_token: 'ghu_token' }),
			Response.json({ id: 42, login: 'pessoa', email: 'pessoa@example.com' }),
		);

		await expect(adapter.identify(GRANT)).resolves.toEqual({ id: '42', login: 'pessoa' });
		expect(fetch.mock.calls[0][0]).toBe(GITHUB_ACCESS_TOKEN_URL);
	});

	it.each([
		['code recusado', [Response.json({ error: 'bad_verification_code' })], GithubErrorKind.FORBIDDEN],
		['rede fora do ar', [new Error('codigo-secreto')], GithubErrorKind.UNAVAILABLE],
		[
			'falha ao ler a conta',
			[Response.json({ access_token: 'ghu_token' }), new Response(null, { status: 503 })],
			GithubErrorKind.UNAVAILABLE,
		],
	])('%s vira erro sem code nem token', async (_, replies, kind) => {
		const error = await failure(setup(...replies).adapter.identify(GRANT));

		expect(error).toMatchObject({ kind });
		expect(String(error)).not.toMatch(/codigo-secreto|ghu_token|segredo-oauth/);
	});
});
