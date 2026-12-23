interface ReturnedRow {
	id: string;
}

export function returnedIds(result: { raw: ReturnedRow[] }): string[] {
	return result.raw.map(({ id }) => id);
}
