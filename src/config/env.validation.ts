import 'reflect-metadata';
import { createPrivateKey } from 'node:crypto';
import { plainToInstance, Transform, Type } from 'class-transformer';
import {
	IsBoolean,
	IsEnum,
	IsIn,
	IsInt,
	IsNotEmpty,
	IsOptional,
	IsString,
	IsUrl,
	Max,
	Min,
	ValidateBy,
	validateSync,
	type ValidationError,
} from 'class-validator';
import { Environment } from './environment.enum.js';
import { LOG_LEVELS, type LogLevel } from './log-level.js';

function isPrivateKey(value: unknown): boolean {
	if (typeof value !== 'string' || value.length === 0) {
		return false;
	}
	try {
		return createPrivateKey(value).type === 'private';
	} catch {
		return false;
	}
}

function IsPrivateKey(): PropertyDecorator {
	return ValidateBy({
		name: 'isPrivateKey',
		validator: {
			validate: isPrivateKey,
			defaultMessage: () => '$property must be a PEM private key',
		},
	});
}

function toBoolean({ obj, key }: { obj: Record<string, unknown>; key: string }): unknown {
	const value = obj[key];
	if (value === undefined || value === true || value === false) {
		return value;
	}
	if (value === 'true') {
		return true;
	}
	if (value === 'false') {
		return false;
	}
	return value;
}

function toPem({ value }: { value: unknown }): unknown {
	return typeof value === 'string' ? value.replaceAll('\\n', '\n') : value;
}

export class DatabaseEnvironmentVariables {
	@IsString()
	@IsNotEmpty()
	POSTGRES_HOST: string;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(65535)
	POSTGRES_PORT: number = 5432;

	@IsString()
	@IsNotEmpty()
	POSTGRES_USER: string;

	@IsString()
	@IsNotEmpty()
	POSTGRES_PASSWORD: string;

	@IsString()
	@IsNotEmpty()
	POSTGRES_DB: string;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(100)
	POSTGRES_POOL_SIZE: number = 10;
}

export class EnvironmentVariables extends DatabaseEnvironmentVariables {
	@IsEnum(Environment)
	NODE_ENV: Environment;

	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(65535)
	PORT: number;

	@IsOptional()
	@IsIn(LOG_LEVELS)
	LOG_LEVEL: LogLevel = 'info';

	@Type(() => Number)
	@IsInt()
	@Min(1)
	GITHUB_APP_ID: number;

	@Type(() => Number)
	@IsInt()
	@Min(1)
	GITHUB_APP_INSTALLATION_ID: number;

	@Transform(toPem)
	@IsPrivateKey()
	GITHUB_APP_PRIVATE_KEY: string;

	@IsOptional()
	@IsUrl({ protocols: ['https'], require_tld: false })
	GITHUB_API_URL: string = 'https://api.github.com';

	@IsOptional()
	@Transform(toBoolean)
	@IsBoolean()
	GITHUB_READ_BRANCH_RULES: boolean = false;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1000)
	@Max(60000)
	GITHUB_REQUEST_TIMEOUT_MS: number = 10000;
}

export class InvalidEnvironmentError extends Error {
	constructor(readonly variables: string[]) {
		super(`Variáveis de ambiente ausentes ou inválidas: ${variables.join(', ')}`);
		this.name = 'InvalidEnvironmentError';
	}
}

function describeErrors(errors: ValidationError[]): string[] {
	return errors.map((error) => {
		const reasons = Object.values(error.constraints ?? {});
		return reasons.length > 0 ? `${error.property} (${reasons.join('; ')})` : error.property;
	});
}

function validate<T extends object>(target: new () => T, config: Record<string, unknown>): T {
	const variables = plainToInstance(target, config, { enableImplicitConversion: true });
	const errors = validateSync(variables, {
		skipMissingProperties: false,
		validationError: { target: false, value: false },
	});

	if (errors.length > 0) {
		throw new InvalidEnvironmentError(describeErrors(errors));
	}

	return variables;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
	return validate(EnvironmentVariables, config);
}

export function validateDatabaseEnv(config: Record<string, unknown>): DatabaseEnvironmentVariables {
	return validate(DatabaseEnvironmentVariables, config);
}
