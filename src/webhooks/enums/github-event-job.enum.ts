export enum GithubEventJob {
	PROCESS = 'PROCESS',
}

export interface GithubEventJobData {
	webhookEventId: string;
	correlationId: string;
}
