export enum NotificationJob {
	SEND = 'SEND',
	PLAN = 'PLAN',
}

export interface PlanNotificationsJobData {
	correlationId: string;
}

export interface NotificationJobData extends PlanNotificationsJobData {
	notificationId: string;
}

export type NotificationsJobData = NotificationJobData | PlanNotificationsJobData;

export function isNotificationJobData(data: NotificationsJobData): data is NotificationJobData {
	return 'notificationId' in data && typeof data.notificationId === 'string';
}
