import { NotificationKind } from '@/notifications/enums/notification-kind.enum.js';
import {
	DeliveryResult,
	PermanentDeliveryError,
	TemporaryDeliveryError,
	type NotificationPayload,
} from '@/notifications/notification-provider.port.js';
import { DeliveryOutcomeUnknownError } from '@/notifications/notification-sender.port.js';
import { N8nNotificationProvider } from './n8n-notification.provider.js';

const URL = 'https://n8n.example.com/webhook/avisos';
const TOKEN = 'token-do-sistema-para-o-n8n-com-32-caracteres';

const payload: NotificationPayload = {
	notificationId: 'notificacao-1',
	kind: NotificationKind.NOTICE,
	chatId: '555',
	parseMode: 'HTML',
	text: 'texto',
};

function provider(reply: () => Promise<Response>) {
	const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(reply);
	return { fetch, n8n: new N8nNotificationProvider({ webhookUrl: URL, serviceToken: TOKEN }, fetch) };
}

function connectionError(code: string): TypeError {
	return new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) });
}

describe('N8nNotificationProvider', () => {
	it('envia com o token de serviço e a chave de idempotência', async () => {
		const { fetch, n8n } = provider(() => Promise.resolve(new Response(null, { status: 200 })));

		await expect(n8n.send(payload)).resolves.toBe(DeliveryResult.DELIVERED);

		const [url, init] = fetch.mock.calls[0];
		const headers = new Headers(init?.headers);
		expect(url).toBe(URL);
		expect(headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
		expect(headers.get('idempotency-key')).toBe('notificacao-1');
		expect(typeof init?.body === 'string' ? JSON.parse(init.body) : null).toEqual(payload);
	});

	it('distingue aceito de entregue', async () => {
		const { n8n } = provider(() => Promise.resolve(new Response(null, { status: 202 })));

		await expect(n8n.send(payload)).resolves.toBe(DeliveryResult.ACCEPTED);
	});

	it('respeita o Retry-After do 429', async () => {
		const { n8n } = provider(() =>
			Promise.resolve(new Response(null, { status: 429, headers: { 'retry-after': '30' } })),
		);

		await expect(n8n.send(payload)).rejects.toEqual(new TemporaryDeliveryError('HTTP_429', 30_000));
	});

	it('trata 5xx como falha temporária', async () => {
		const { n8n } = provider(() => Promise.resolve(new Response(null, { status: 503 })));

		await expect(n8n.send(payload)).rejects.toBeInstanceOf(TemporaryDeliveryError);
	});

	it('trata 4xx de contrato como falha permanente', async () => {
		const { n8n } = provider(() => Promise.resolve(new Response(null, { status: 400 })));

		await expect(n8n.send(payload)).rejects.toEqual(new PermanentDeliveryError('HTTP_400'));
	});

	it('marca timeout como resultado desconhecido', async () => {
		const { n8n } = provider(() => Promise.reject(new DOMException('timeout', 'TimeoutError')));

		await expect(n8n.send(payload)).rejects.toBeInstanceOf(DeliveryOutcomeUnknownError);
	});

	it('marca conexão cortada no meio como resultado desconhecido', async () => {
		const { n8n } = provider(() => Promise.reject(connectionError('ECONNRESET')));

		await expect(n8n.send(payload)).rejects.toBeInstanceOf(DeliveryOutcomeUnknownError);
	});

	it('trata conexão recusada como falha temporária, porque nada foi enviado', async () => {
		const { n8n } = provider(() => Promise.reject(connectionError('ECONNREFUSED')));

		await expect(n8n.send(payload)).rejects.toEqual(new TemporaryDeliveryError('ECONNREFUSED'));
	});
});
