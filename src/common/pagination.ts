import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

export const MAX_PER_PAGE = 100;
export const DEFAULT_PER_PAGE = 20;
export const SORT_DIRECTIONS = ['asc', 'desc'] as const;

export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export interface Page<T> {
	data: T[];
	page: number;
	perPage: number;
	total: number;
}

function capPerPage({ value }: { value: unknown }): unknown {
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed > MAX_PER_PAGE ? MAX_PER_PAGE : value;
}

export class PaginationQueryDto {
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	page: number = 1;

	@IsOptional()
	@Transform(capPerPage)
	@Type(() => Number)
	@IsInt()
	@Min(1)
	perPage: number = DEFAULT_PER_PAGE;
}

export class SortedPaginationQueryDto extends PaginationQueryDto {
	@IsOptional()
	@IsIn(SORT_DIRECTIONS)
	direction: SortDirection = 'desc';
}

export async function paginate<Entity extends ObjectLiteral, Item>(
	query: SelectQueryBuilder<Entity>,
	{ page, perPage }: Pick<PaginationQueryDto, 'page' | 'perPage'>,
	toItem: (entity: Entity) => Item,
): Promise<Page<Item>> {
	const [rows, total] = await query
		.take(perPage)
		.skip((page - 1) * perPage)
		.getManyAndCount();
	return { data: rows.map(toItem), page, perPage, total };
}

export function pageOf<Item>(
	items: Item[],
	{ page, perPage }: Pick<PaginationQueryDto, 'page' | 'perPage'>,
): Page<Item> {
	const start = (page - 1) * perPage;
	return { data: items.slice(start, start + perPage), page, perPage, total: items.length };
}

export function sortDirection(direction: SortDirection): 'ASC' | 'DESC' {
	return direction === 'asc' ? 'ASC' : 'DESC';
}
