export enum NotificationJob {
	SEND = 'SEND',
}

export interface NotificationJobData {
	notificationId: string;
	correlationId: string;
}
