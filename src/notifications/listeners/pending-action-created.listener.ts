import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PENDING_ACTION_EVENTS, PendingActionEvent } from '@/pending-actions/events/pending-action.events.js';
import { NotificationPlanner } from '@/notifications/notification-planner.service.js';

@Injectable()
export class PendingActionCreatedListener {
	private readonly logger = new Logger(PendingActionCreatedListener.name);

	constructor(private readonly planner: NotificationPlanner) {}

	@OnEvent(PENDING_ACTION_EVENTS.CREATED)
	async handle({ pendingActionId }: PendingActionEvent): Promise<void> {
		try {
			await this.planner.planNotice(pendingActionId);
		} catch (error) {
			this.logger.error({ pendingActionId, err: error }, 'Falha ao planejar o aviso da pendência');
		}
	}
}
