import { IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '@/common/pagination.js';

export class OverdueQueryDto extends PaginationQueryDto {
	@IsOptional()
	@IsUUID()
	projectId?: string;

	@IsOptional()
	@IsUUID()
	responsibleUserId?: string;
}
