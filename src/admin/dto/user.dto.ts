import { IsEnum, IsOptional, IsString, Length, Matches } from 'class-validator';
import { IsOmittable } from '@/common/validation.js';
import { GITHUB_LOGIN } from '@/queries/dto/pull-requests-query.dto.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';

export const GITHUB_ID = /^[1-9]\d{0,18}$/;

export class CreateUserDto {
	@IsString()
	@Length(1, 120)
	name: string;

	@IsEnum(UserRole)
	role: UserRole;

	@IsOptional()
	@Matches(GITHUB_ID)
	githubUserId?: string | null;

	@IsOptional()
	@Matches(GITHUB_LOGIN)
	githubLogin?: string | null;
}

export class UpdateUserDto {
	@IsOmittable()
	@IsString()
	@Length(1, 120)
	name?: string;

	@IsOmittable()
	@IsEnum(UserRole)
	role?: UserRole;

	@IsOmittable()
	@IsEnum(UserStatus)
	status?: UserStatus;

	@IsOptional()
	@Matches(GITHUB_ID)
	githubUserId?: string | null;

	@IsOptional()
	@Matches(GITHUB_LOGIN)
	githubLogin?: string | null;
}
