import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { businessCalendar } from './business-calendar.js';
import { isEscalated, reminderSequence, slaHoursByType, type NotificationSettings } from './notification-schedule.js';

const settings: NotificationSettings = {
	calendar: businessCalendar({
		TZ: 'America/Sao_Paulo',
		BUSINESS_DAYS: '1,2,3,4,5',
		BUSINESS_HOURS_START: '09:00',
		BUSINESS_HOURS_END: '18:00',
	}),
	slaHours: slaHoursByType({ SLA_REVIEW_HOURS: 9, SLA_CHANGES_HOURS: 18, SLA_BLOCKER_HOURS: 9, SLA_MERGE_HOURS: 9 }),
	reminderHours: 24,
	escalationHours: 27,
};

const review = { type: PendingActionType.REVIEW, pendingSince: new Date('2026-12-21T09:00:00-03:00') };

describe('reminderSequence', () => {
	it('não lembra antes de vencer o prazo em horas úteis', () => {
		expect(reminderSequence(review, new Date('2026-12-21T17:59:00-03:00'), settings)).toBeNull();
	});

	it('lembra uma vez no vencimento e no máximo uma vez por intervalo depois', () => {
		expect(reminderSequence(review, new Date('2026-12-21T18:00:00-03:00'), settings)).toBe(1);
		expect(reminderSequence(review, new Date('2026-12-22T17:59:00-03:00'), settings)).toBe(1);
		expect(reminderSequence(review, new Date('2026-12-22T18:00:00-03:00'), settings)).toBe(2);
	});

	it('usa o prazo do tipo da pendência', () => {
		const changes = { ...review, type: PendingActionType.CHANGES };

		expect(reminderSequence(changes, new Date('2026-12-22T10:00:00-03:00'), settings)).toBeNull();
		expect(reminderSequence(changes, new Date('2026-12-22T18:00:00-03:00'), settings)).toBe(1);
	});
});

describe('isEscalated', () => {
	it('escalona depois do limite em horas úteis', () => {
		expect(isEscalated(review, new Date('2026-12-23T17:59:00-03:00'), settings)).toBe(false);
		expect(isEscalated(review, new Date('2026-12-23T18:00:00-03:00'), settings)).toBe(true);
	});
});
