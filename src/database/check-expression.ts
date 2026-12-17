export function inValues(column: string, values: readonly string[]): string {
	return `"${column}" IN (${values.map((value) => `'${value}'`).join(', ')})`;
}
