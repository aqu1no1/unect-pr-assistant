export const LOCK_TTL_SECONDS = 120;

export class ResourceLockedError extends Error {
	constructor(readonly key: string) {
		super(`Recurso ocupado: ${key}`);
		this.name = 'ResourceLockedError';
	}
}

export abstract class ResourceLock {
	abstract runExclusive<T>(key: string, action: () => Promise<T>): Promise<T>;
}

export function pullRequestLockKey(pullRequestId: string): string {
	return `lock:pr-${pullRequestId}`;
}
