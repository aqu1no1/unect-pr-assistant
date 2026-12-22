import { Injectable, Logger } from '@nestjs/common';
import {
	DeliveryResult,
	type NotificationPayload,
	type NotificationProvider,
} from '@/notifications/notification-provider.port.js';

@Injectable()
export class MockNotificationProvider implements NotificationProvider {
	private readonly logger = new Logger(MockNotificationProvider.name);
	readonly sent: NotificationPayload[] = [];

	send(payload: NotificationPayload): Promise<DeliveryResult> {
		this.sent.push(payload);
		this.logger.debug({ notificationId: payload.notificationId, kind: payload.kind }, 'Aviso registrado pelo mock');
		return Promise.resolve(DeliveryResult.DELIVERED);
	}
}
