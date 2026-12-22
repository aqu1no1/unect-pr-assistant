import { DeliveryOutcomeUnknownError } from '@/notifications/notification-sender.port.js';
import {
	DeliveryResult,
	PermanentDeliveryError,
	TemporaryDeliveryError,
	type NotificationPayload,
	type NotificationProvider,
} from '@/notifications/notification-provider.port.js';

export const N8N_REQUEST_TIMEOUT_MS = 10_000;

const NOT_SENT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);

export interface N8nCredentials {
	webhookUrl: string;
	serviceToken: string;
}

function errorCode(error: unknown): string | null {
	const cause = error instanceof Error ? error.cause : undefined;
	if (typeof cause === 'object' && cause !== null && 'code' in cause && typeof cause.code === 'string') {
		return cause.code;
	}
	return null;
}

function retryAfterMs(response: Response): number | null {
	const header = response.headers.get('retry-after');
	if (header === null) {
		return null;
	}
	const seconds = Number(header);
	if (Number.isFinite(seconds) && seconds >= 0) {
		return seconds * 1_000;
	}
	const date = Date.parse(header);
	return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

export class N8nNotificationProvider implements NotificationProvider {
	constructor(
		private readonly credentials: N8nCredentials,
		private readonly fetch: typeof globalThis.fetch = globalThis.fetch,
	) {}

	async send(payload: NotificationPayload): Promise<DeliveryResult> {
		const response = await this.post(payload);
		await response.body?.cancel();
		if (response.status === 202) {
			return DeliveryResult.ACCEPTED;
		}
		if (response.ok) {
			return DeliveryResult.DELIVERED;
		}
		if (response.status === 429) {
			throw new TemporaryDeliveryError('HTTP_429', retryAfterMs(response));
		}
		if (response.status >= 500 || response.status === 408) {
			throw new TemporaryDeliveryError(`HTTP_${response.status}`);
		}
		throw new PermanentDeliveryError(`HTTP_${response.status}`);
	}

	private async post(payload: NotificationPayload): Promise<Response> {
		try {
			return await this.fetch(this.credentials.webhookUrl, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${this.credentials.serviceToken}`,
					'content-type': 'application/json',
					'idempotency-key': payload.notificationId,
				},
				body: JSON.stringify(payload),
				redirect: 'error',
				signal: AbortSignal.timeout(N8N_REQUEST_TIMEOUT_MS),
			});
		} catch (error) {
			const code = errorCode(error);
			if (code !== null && NOT_SENT_CODES.has(code)) {
				throw new TemporaryDeliveryError(code, null, { cause: error });
			}
			throw new DeliveryOutcomeUnknownError(payload.notificationId, { cause: error });
		}
	}
}
