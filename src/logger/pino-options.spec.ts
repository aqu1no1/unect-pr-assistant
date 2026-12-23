import { IncomingMessage, ServerResponse } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { Socket } from 'node:net';
import { Writable } from 'node:stream';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import { Environment } from '@/config/environment.enum.js';
import { buildPinoHttpOptions, REQUEST_ID_HEADER, resolveRequestId } from './pino-options.js';
import { redactSensitive } from './redact.js';

function captureLogs(): { stream: Writable; lines: string[] } {
	const lines: string[] = [];
	const stream = new Writable({
		write(chunk: Buffer, _encoding, callback) {
			lines.push(chunk.toString());
			callback();
		},
	});
	return { stream, lines };
}

function fakeExchange(headers: Record<string, string>): { req: IncomingMessage; res: ServerResponse } {
	const req = new IncomingMessage(new Socket());
	req.headers = headers;
	const res = new ServerResponse(req);
	return { req, res };
}

describe('buildPinoHttpOptions', () => {
	it('mascara headers e campos sensíveis', () => {
		const options = buildPinoHttpOptions(Environment.PRODUCTION, 'info');
		const { stream, lines } = captureLogs();
		const logger = pino({ level: 'info', redact: options.redact }, stream);

		logger.info(
			{
				req: {
					headers: {
						authorization: 'Bearer token-real',
						cookie: 'sessao=abc',
						'x-hub-signature-256': 'sha256=assinatura',
					},
				},
				github: { token: 'ghs_token', privateKey: 'chave-privada' },
			},
			'request',
		);

		const output = lines.join('');
		expect(output).not.toContain('token-real');
		expect(output).not.toContain('sessao=abc');
		expect(output).not.toContain('assinatura');
		expect(output).not.toContain('ghs_token');
		expect(output).not.toContain('chave-privada');
		expect(output).toContain('[REDACTED]');
	});

	it('não registra a query, que no callback do OAuth traz code e state', () => {
		const { stream, lines } = captureLogs();
		const { req, res } = fakeExchange({});
		req.url = '/api/telegram-links/callback?code=codigo-secreto&state=estado-secreto';

		pinoHttp(buildPinoHttpOptions(Environment.PRODUCTION, 'info'), stream)(req, res);
		req.log.info('callback');

		const output = lines.join('');
		expect(output).toContain('/api/telegram-links/callback');
		expect(output).not.toMatch(/codigo-secreto|estado-secreto/);
	});

	it('mascara segredos em qualquer profundidade e não registra payloads', () => {
		const options = buildPinoHttpOptions(Environment.PRODUCTION, 'info');
		const { stream, lines } = captureLogs();
		const logger = pino({ level: 'info', redact: options.redact, formatters: options.formatters }, stream);
		const privateKey = generateKeyPairSync('rsa', { modulusLength: 1024 })
			.privateKey.export({ type: 'pkcs8', format: 'pem' })
			.toString();

		logger.info(
			{
				deliveryId: 'entrega-1',
				job: { data: { github: { auth: { token: 'ghs_profundo', privateKey } } } },
				retries: [{ headers: { Authorization: 'Bearer token-na-lista' } }],
				n8n: { serviceToken: 'token-do-n8n', response: { body: '{"mensagem":"conteúdo"}' } },
				webhook: {
					signature: 'sha256=assinatura-funda',
					payload: { pull_request: { title: 'segredo do PR' } },
				},
				oauth: { clientSecret: 'segredo-oauth', accessToken: 'gho_token' },
			},
			'evento',
		);

		const output = lines.join('');
		for (const secret of [
			'ghs_profundo',
			'PRIVATE KEY',
			'token-na-lista',
			'token-do-n8n',
			'conteúdo',
			'assinatura-funda',
			'segredo do PR',
			'segredo-oauth',
			'gho_token',
		]) {
			expect(output).not.toContain(secret);
		}
		expect(JSON.parse(output)).toMatchObject({ deliveryId: 'entrega-1', msg: 'evento' });
	});

	it('mantém erros e valores comuns como estão', () => {
		const error = new Error('falhou');

		expect(redactSensitive({ err: error, count: 2, list: [1, 'a'] })).toEqual({
			err: error,
			count: 2,
			list: [1, 'a'],
		});
	});

	it('usa saída legível só em desenvolvimento', () => {
		expect(buildPinoHttpOptions(Environment.DEVELOPMENT, 'debug').transport).toBeDefined();
		expect(buildPinoHttpOptions(Environment.PRODUCTION, 'info').transport).toBeUndefined();
		expect(buildPinoHttpOptions(Environment.TEST, 'silent').transport).toBeUndefined();
	});
});

describe('resolveRequestId', () => {
	it('reaproveita um request id seguro vindo do cliente', () => {
		const { req, res } = fakeExchange({ [REQUEST_ID_HEADER]: 'abc12345-req' });

		expect(resolveRequestId(req, res)).toBe('abc12345-req');
		expect(res.getHeader(REQUEST_ID_HEADER)).toBe('abc12345-req');
	});

	it('gera um novo id quando o recebido é inseguro', () => {
		const { req, res } = fakeExchange({ [REQUEST_ID_HEADER]: 'id com espaço\n' });
		const requestId = resolveRequestId(req, res);

		expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
		expect(res.getHeader(REQUEST_ID_HEADER)).toBe(requestId);
	});
});
