import { ArrayMaxSize, IsArray, IsOptional, IsString, Length, Matches } from 'class-validator';
import { GITHUB_ID } from './user.dto.js';

export const REPOSITORY_FULL_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

export class CreateRepositoryDto {
	@Matches(GITHUB_ID)
	githubRepositoryId: string;

	@Matches(GITHUB_ID)
	installationId: string;

	@Matches(REPOSITORY_FULL_NAME)
	fullName: string;

	@IsOptional()
	@IsArray()
	@ArrayMaxSize(50)
	@IsString({ each: true })
	@Length(1, 255, { each: true })
	requiredChecks?: string[];
}

export class UpdateRepositoryDto {
	@IsOptional()
	@Matches(GITHUB_ID)
	installationId?: string;

	@IsOptional()
	@Matches(REPOSITORY_FULL_NAME)
	fullName?: string;

	@IsOptional()
	@IsArray()
	@ArrayMaxSize(50)
	@IsString({ each: true })
	@Length(1, 255, { each: true })
	requiredChecks?: string[];
}
