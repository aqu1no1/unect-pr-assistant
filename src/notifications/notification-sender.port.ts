import type { JobContext } from '@/queues/job-context.js';

export const NOTIFICATION_SENDER = Symbol('NOTIFICATION_SENDER');

export interface NotificationSender {
	send(notificationId: string, context: JobContext): Promise<void>;
	plan(context: JobContext): Promise<void>;
}

export class DeliveryOutcomeUnknownError extends Error {
	constructor(
		readonly notificationId: string,
		options?: ErrorOptions,
	) {
		super(`Resultado do envio da notificação ${notificationId} é desconhecido`, options);
		this.name = 'DeliveryOutcomeUnknownError';
	}
}
