import type { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { businessCalendar } from './business-calendar.js';
import { slaHoursByType, type NotificationSettings } from './notification-schedule.js';

export const NOTIFICATION_SETTINGS = Symbol('NOTIFICATION_SETTINGS');

export function notificationSettings(config: ConfigService<EnvironmentVariables, true>): NotificationSettings {
	const get = <K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K] =>
		config.get(key, { infer: true });
	return {
		calendar: businessCalendar({
			TZ: get('TZ'),
			BUSINESS_DAYS: get('BUSINESS_DAYS'),
			BUSINESS_HOURS_START: get('BUSINESS_HOURS_START'),
			BUSINESS_HOURS_END: get('BUSINESS_HOURS_END'),
		}),
		slaHours: slaHoursByType({
			SLA_REVIEW_HOURS: get('SLA_REVIEW_HOURS'),
			SLA_CHANGES_HOURS: get('SLA_CHANGES_HOURS'),
			SLA_BLOCKER_HOURS: get('SLA_BLOCKER_HOURS'),
			SLA_MERGE_HOURS: get('SLA_MERGE_HOURS'),
		}),
		reminderHours: get('NOTIFICATION_REMINDER_HOURS'),
		escalationHours: get('ESCALATION_HOURS'),
	};
}

export const notificationSettingsProvider: FactoryProvider<NotificationSettings> = {
	provide: NOTIFICATION_SETTINGS,
	inject: [ConfigService],
	useFactory: notificationSettings,
};
