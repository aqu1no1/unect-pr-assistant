import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { IsOmittable } from '@/common/validation.js';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';

export class CreateProjectDto {
	@IsString()
	@Length(1, 120)
	name: string;

	@IsOmittable()
	@IsInt()
	@Min(1)
	@Max(10)
	requiredApprovals?: number;

	@IsOptional()
	@IsUUID()
	mergeOwnerUserId?: string | null;

	@IsOmittable()
	@IsBoolean()
	notifyTeamReviews?: boolean;

	@IsOmittable()
	@IsBoolean()
	exposePrTitle?: boolean;
}

export class UpdateProjectDto extends CreateProjectDto {
	@IsOmittable()
	@IsString()
	@Length(1, 120)
	declare name: string;

	@IsOmittable()
	@IsEnum(ProjectStatus)
	status?: ProjectStatus;
}
