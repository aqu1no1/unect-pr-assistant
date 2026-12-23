import { ArrayMaxSize, IsArray, IsString, Length, Matches } from 'class-validator';
import { IsOmittable } from '@/common/validation.js';
import { GITHUB_ID, REPOSITORY_FULL_NAME } from '@/github/github-identifiers.js';

export class CreateRepositoryDto {
	@Matches(GITHUB_ID)
	githubRepositoryId: string;

	@Matches(GITHUB_ID)
	installationId: string;

	@Matches(REPOSITORY_FULL_NAME)
	fullName: string;

	@IsOmittable()
	@IsArray()
	@ArrayMaxSize(50)
	@IsString({ each: true })
	@Length(1, 255, { each: true })
	requiredChecks?: string[];
}

export class UpdateRepositoryDto {
	@IsOmittable()
	@Matches(GITHUB_ID)
	installationId?: string;

	@IsOmittable()
	@Matches(REPOSITORY_FULL_NAME)
	fullName?: string;

	@IsOmittable()
	@IsArray()
	@ArrayMaxSize(50)
	@IsString({ each: true })
	@Length(1, 255, { each: true })
	requiredChecks?: string[];
}
