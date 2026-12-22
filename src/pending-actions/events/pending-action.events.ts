export const PENDING_ACTION_EVENTS = {
	CREATED: 'pending_action.created',
	RESOLVED: 'pending_action.resolved',
} as const;

export class PendingActionEvent {
	constructor(readonly pendingActionId: string) {}
}
