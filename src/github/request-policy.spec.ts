import { GithubErrorKind } from './github.error.js';
import { backoffMs, classifyFailure, decideRetry, MAX_ATTEMPTS, MAX_WAIT_MS } from './request-policy.js';

const now = Date.UTC(2026, 11, 17, 12, 0, 0);
const noJitter = (): number => 0;
const fullJitter = (): number => 0.999;

describe('decideRetry', () => {
	it('respeita o Retry-After de um 429', () => {
		expect(
			decideRetry({ status: 429, headers: { 'retry-after': '3' }, attempt: 1, now, random: noJitter }),
		).toEqual({ retry: true, delayMs: 3000 });
	});

	it('espera até o reset quando a cota acabou', () => {
		const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(now / 1000 + 10) };

		expect(decideRetry({ status: 403, headers, attempt: 1, now, random: noJitter })).toEqual({
			retry: true,
			delayMs: 10_000,
		});
	});

	it('usa backoff quando o 429 não diz quanto esperar', () => {
		expect(decideRetry({ status: 429, headers: {}, attempt: 2, now, random: noJitter })).toEqual({
			retry: true,
			delayMs: 1000,
		});
	});

	it('não espera dentro do processo acima do limite', () => {
		const retryAfter = String(MAX_WAIT_MS / 1000 + 1);

		expect(
			decideRetry({ status: 429, headers: { 'retry-after': retryAfter }, attempt: 1, now, random: noJitter }),
		).toEqual({ retry: false });
	});

	it.each([500, 502, 503, 504, null])('tenta de novo quando o status é %s', (status) => {
		expect(decideRetry({ status, headers: {}, attempt: 1, now, random: noJitter })).toEqual({
			retry: true,
			delayMs: 500,
		});
	});

	it.each([400, 401, 403, 404, 422])('não tenta de novo quando o status é %i sem sinal de rate limit', (status) => {
		expect(decideRetry({ status, headers: {}, attempt: 1, now, random: noJitter })).toEqual({ retry: false });
	});

	it('para no limite de tentativas', () => {
		expect(decideRetry({ status: 503, headers: {}, attempt: MAX_ATTEMPTS, now, random: noJitter })).toEqual({
			retry: false,
		});
	});
});

describe('backoffMs', () => {
	it('dobra a cada tentativa e soma jitter de até o mesmo valor', () => {
		expect([1, 2, 3].map((attempt) => backoffMs(attempt, noJitter))).toEqual([500, 1000, 2000]);
		expect([1, 2, 3].map((attempt) => backoffMs(attempt, fullJitter))).toEqual([999, 1999, 3998]);
	});
});

describe('classifyFailure', () => {
	it.each([
		[404, {}, GithubErrorKind.NOT_FOUND],
		[401, {}, GithubErrorKind.FORBIDDEN],
		[403, {}, GithubErrorKind.FORBIDDEN],
		[403, { 'x-ratelimit-remaining': '0' }, GithubErrorKind.RATE_LIMITED],
		[403, { 'retry-after': '60' }, GithubErrorKind.RATE_LIMITED],
		[429, {}, GithubErrorKind.RATE_LIMITED],
		[500, {}, GithubErrorKind.UNAVAILABLE],
		[null, {}, GithubErrorKind.UNAVAILABLE],
		[422, {}, GithubErrorKind.UNEXPECTED],
	])('classifica %s %o como %s', (status, headers, kind) => {
		expect(classifyFailure(status, headers)).toBe(kind);
	});
});
