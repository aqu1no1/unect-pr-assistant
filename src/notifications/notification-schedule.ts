import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { addBusinessHours, type BusinessCalendar } from './business-calendar.js';

const HOUR_MS = 60 * 60 * 1000;

export interface NotificationSettings {
	calendar: BusinessCalendar;
	slaHours: Record<PendingActionType, number>;
	reminderHours: number;
	escalationHours: number;
}

export interface SlaSettings {
	SLA_REVIEW_HOURS: number;
	SLA_CHANGES_HOURS: number;
	SLA_BLOCKER_HOURS: number;
	SLA_MERGE_HOURS: number;
}

export function slaHoursByType(settings: SlaSettings): Record<PendingActionType, number> {
	return {
		[PendingActionType.REVIEW]: settings.SLA_REVIEW_HOURS,
		[PendingActionType.CHANGES]: settings.SLA_CHANGES_HOURS,
		[PendingActionType.CONFLICT]: settings.SLA_BLOCKER_HOURS,
		[PendingActionType.FAILING_CHECKS]: settings.SLA_BLOCKER_HOURS,
		[PendingActionType.MERGE]: settings.SLA_MERGE_HOURS,
	};
}

export interface ScheduledAction {
	type: PendingActionType;
	pendingSince: Date;
}

export interface ReminderHistory {
	count: number;
	lastAt: Date | null;
}

export const NO_REMINDERS: ReminderHistory = { count: 0, lastAt: null };

export function reminderSequence(
	action: ScheduledAction,
	now: Date,
	settings: NotificationSettings,
	history: ReminderHistory = NO_REMINDERS,
): number | null {
	const deadline = addBusinessHours(action.pendingSince, settings.slaHours[action.type], settings.calendar);
	if (now < deadline) {
		return null;
	}
	if (history.lastAt !== null && now.getTime() - history.lastAt.getTime() < settings.reminderHours * HOUR_MS) {
		return null;
	}
	return history.count + 1;
}

export function isEscalated(action: ScheduledAction, now: Date, settings: NotificationSettings): boolean {
	return now >= addBusinessHours(action.pendingSince, settings.escalationHours, settings.calendar);
}

export function notificationDedupKey(pendingActionId: string, suffix: string): string {
	return `${pendingActionId}:${suffix}`;
}
