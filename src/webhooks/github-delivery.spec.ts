import { isSupportedEvent, readDeliveryHeaders, readGithubPayload } from './github-delivery.js';

const SHA = 'a'.repeat(40);
const origin = { installation: { id: 1 }, repository: { id: 99 } };

function headers(values: Record<string, string>) {
	return readDeliveryHeaders(new Request('http://localhost', { headers: values }).headers);
}

describe('readGithubPayload', () => {
	it.each(['pull_request', 'pull_request_review', 'pull_request_review_thread'])(
		'lê número e head_sha do PR em %s',
		(event) => {
			const payload = { ...origin, action: 'opened', pull_request: { number: 7, head: { sha: SHA } } };

			expect(readGithubPayload(event, payload)).toEqual({
				action: 'opened',
				installationId: '1',
				githubRepositoryId: '99',
				pullRequestNumber: 7,
				headSha: SHA,
			});
		},
	);

	it.each([
		['check_run', { check_run: { head_sha: SHA } }],
		['check_suite', { check_suite: { head_sha: SHA } }],
		['status', { sha: SHA }],
	])('lê só o head_sha em %s', (event, payload) => {
		expect(readGithubPayload(event, { ...origin, ...payload })).toMatchObject({
			pullRequestNumber: null,
			headSha: SHA,
		});
	});

	it.each([[null], ['texto'], [[]], [{ repository: { id: '99' }, pull_request: { number: -1, head: null } }]])(
		'devolve nulo no que falta ou tem tipo inesperado: %j',
		(payload) => {
			expect(readGithubPayload('pull_request', payload)).toEqual({
				action: null,
				installationId: null,
				githubRepositoryId: null,
				pullRequestNumber: null,
				headSha: null,
			});
		},
	);
});

describe('readDeliveryHeaders', () => {
	it('lê entrega e evento', () => {
		expect(headers({ 'x-github-delivery': '72d3162e-cc78-11e3', 'x-github-event': 'pull_request' })).toEqual({
			deliveryId: '72d3162e-cc78-11e3',
			event: 'pull_request',
		});
	});

	it('descarta valores ausentes ou fora do formato', () => {
		expect(headers({ 'x-github-delivery': 'com:dois:pontos', 'x-github-event': 'Evento Estranho' })).toEqual({
			deliveryId: null,
			event: null,
		});
		expect(headers({})).toEqual({ deliveryId: null, event: null });
	});
});

describe('isSupportedEvent', () => {
	it('aceita os eventos de PR e de checks e recusa os demais', () => {
		expect(isSupportedEvent('pull_request')).toBe(true);
		expect(isSupportedEvent('status')).toBe(true);
		expect(isSupportedEvent('installation_repositories')).toBe(false);
		expect(isSupportedEvent('ping')).toBe(false);
	});
});
