import type { NotificationKind } from './enums/notification-kind.enum.js';

export const NOTIFICATION_PROVIDER = Symbol('NOTIFICATION_PROVIDER');

export interface NotificationPayload {
	notificationId: string;
	kind: NotificationKind;
	chatId: string;
	parseMode: 'HTML';
	text: string;
}

export enum DeliveryResult {
	DELIVERED = 'DELIVERED',
	ACCEPTED = 'ACCEPTED',
}

export interface NotificationProvider {
	send(payload: NotificationPayload): Promise<DeliveryResult>;
}

export class TemporaryDeliveryError extends Error {
	constructor(
		readonly code: string,
		readonly retryAfterMs: number | null = null,
		options?: ErrorOptions,
	) {
		super(`Falha temporária no envio da notificação: ${code}`, options);
		this.name = 'TemporaryDeliveryError';
	}
}

export class PermanentDeliveryError extends Error {
	constructor(readonly code: string) {
		super(`Falha permanente no envio da notificação: ${code}`);
		this.name = 'PermanentDeliveryError';
	}
}
