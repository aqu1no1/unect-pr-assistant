export enum PrSyncJob {
	RECONCILE_ALL = 'RECONCILE_ALL',
	RECONCILE_REPOSITORY = 'RECONCILE_REPOSITORY',
	REFRESH_MERGEABLE = 'REFRESH_MERGEABLE',
}

export interface ReconcileAllJobData {
	correlationId: string;
}

export interface ReconcileRepositoryJobData {
	repositoryId: string;
	correlationId: string;
}

export interface RefreshMergeableJobData {
	repositoryId: string;
	number: number;
	check: number;
	correlationId: string;
}

export type PrSyncJobData = ReconcileAllJobData | ReconcileRepositoryJobData | RefreshMergeableJobData;

export function isReconcileRepositoryJobData(data: PrSyncJobData): data is ReconcileRepositoryJobData {
	return 'repositoryId' in data && typeof data.repositoryId === 'string';
}

export function isRefreshMergeableJobData(data: PrSyncJobData): data is RefreshMergeableJobData {
	return (
		isReconcileRepositoryJobData(data) &&
		'number' in data &&
		typeof data.number === 'number' &&
		'check' in data &&
		typeof data.check === 'number'
	);
}
