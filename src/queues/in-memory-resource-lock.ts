import { ResourceLock, ResourceLockedError } from './resource-lock.js';

export class InMemoryResourceLock extends ResourceLock {
	private readonly held = new Set<string>();

	async runExclusive<T>(key: string, action: () => Promise<T>): Promise<T> {
		if (this.held.has(key)) {
			throw new ResourceLockedError(key);
		}
		this.held.add(key);
		try {
			return await action();
		} finally {
			this.held.delete(key);
		}
	}
}
