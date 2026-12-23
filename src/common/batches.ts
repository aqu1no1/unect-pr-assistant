export const NO_ID = '00000000-0000-0000-0000-000000000000';

export async function forEachBatch<T extends { id: string }>(
	batchSize: number,
	load: (afterId: string) => Promise<T[]>,
	handle: (rows: T[]) => Promise<void>,
): Promise<number> {
	let total = 0;
	let afterId = NO_ID;
	for (;;) {
		const rows = await load(afterId);
		await handle(rows);
		total += rows.length;
		if (rows.length < batchSize) {
			return total;
		}
		afterId = rows[rows.length - 1].id;
	}
}
