export interface CachedResponse {
	etag: string;
	status: number;
	url: string;
	headers: Record<string, string | number | undefined>;
	data: unknown;
}

export class EtagCache {
	private readonly entries = new Map<string, CachedResponse>();

	constructor(private readonly maxEntries: number) {}

	get(key: string): CachedResponse | undefined {
		const entry = this.entries.get(key);
		if (entry !== undefined) {
			this.entries.delete(key);
			this.entries.set(key, entry);
		}
		return entry;
	}

	set(key: string, entry: CachedResponse): void {
		this.entries.delete(key);
		this.entries.set(key, entry);
		if (this.entries.size > this.maxEntries) {
			const oldest = this.entries.keys().next();
			if (oldest.done !== true) {
				this.entries.delete(oldest.value);
			}
		}
	}

	get size(): number {
		return this.entries.size;
	}
}
