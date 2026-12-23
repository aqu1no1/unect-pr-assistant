import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';

export class CreateProjectDto {
	@IsString()
	@Length(1, 120)
	name: string;

	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(10)
	requiredApprovals?: number;

	@IsOptional()
	@IsUUID()
	mergeOwnerUserId?: string | null;

	@IsOptional()
	@IsBoolean()
	notifyTeamReviews?: boolean;

	@IsOptional()
	@IsBoolean()
	exposePrTitle?: boolean;
}

export class UpdateProjectDto extends CreateProjectDto {
	@IsOptional()
	@IsString()
	@Length(1, 120)
	declare name: string;

	@IsOptional()
	@IsEnum(ProjectStatus)
	status?: ProjectStatus;
}
