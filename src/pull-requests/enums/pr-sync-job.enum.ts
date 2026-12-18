export enum PrSyncJob {
	RECONCILE_ALL = 'RECONCILE_ALL',
	RECONCILE_REPOSITORY = 'RECONCILE_REPOSITORY',
}

export interface ReconcileAllJobData {
	correlationId: string;
}

export interface ReconcileRepositoryJobData {
	repositoryId: string;
	correlationId: string;
}

export type PrSyncJobData = ReconcileAllJobData | ReconcileRepositoryJobData;

export function isReconcileRepositoryJobData(data: PrSyncJobData): data is ReconcileRepositoryJobData {
	return 'repositoryId' in data && typeof data.repositoryId === 'string';
}
