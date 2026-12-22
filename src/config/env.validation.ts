import 'reflect-metadata';
import { createPrivateKey } from 'node:crypto';
import { plainToInstance, Transform, Type } from 'class-transformer';
import {
	IsBoolean,
	IsEnum,
	IsIn,
	IsInt,
	IsNotEmpty,
	IsNumber,
	IsOptional,
	IsString,
	IsTimeZone,
	IsUrl,
	Matches,
	Max,
	Min,
	MinLength,
	ValidateBy,
	ValidateIf,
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

function OnlyDisabledOutsideProduction(): PropertyDecorator {
	return ValidateBy({
		name: 'queuesDisabledOutsideProduction',
		validator: {
			validate: (value: unknown, args) =>
				value !== false ||
				(typeof args?.object === 'object' &&
					'NODE_ENV' in args.object &&
					args.object.NODE_ENV !== Environment.PRODUCTION),
			defaultMessage: () => '$property só pode ser false fora de produção',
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

function emptyToUndefined({ value }: { value: unknown }): unknown {
	return value === '' ? undefined : value;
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

	@IsOptional()
	@IsTimeZone()
	TZ: string = 'America/Sao_Paulo';

	@IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
	APP_PUBLIC_URL: string;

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

	@IsString()
	@IsNotEmpty()
	GITHUB_APP_CLIENT_ID: string;

	@IsString()
	@IsNotEmpty()
	GITHUB_APP_CLIENT_SECRET: string;

	@IsString()
	@MinLength(16)
	GITHUB_WEBHOOK_SECRET: string;

	@IsString()
	@MinLength(32)
	BOT_BACKEND_SERVICE_TOKEN: string;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(60)
	TELEGRAM_LINK_TOKEN_TTL_MINUTES: number = 10;

	@IsOptional()
	@Transform(toBoolean)
	@IsBoolean()
	GITHUB_READ_BRANCH_RULES: boolean = false;

	@IsOptional()
	@Type(() => Number)
	@IsNumber()
	@Min(0)
	@Max(0.9)
	GITHUB_RATE_LIMIT_RESERVE_RATIO: number = 0.1;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(1440)
	RECONCILE_INTERVAL_MINUTES: number = 15;

	@IsOptional()
	@Transform(toBoolean)
	@IsBoolean()
	@OnlyDisabledOutsideProduction()
	QUEUES_ENABLED: boolean = true;

	@ValidateIf((variables: EnvironmentVariables) => variables.QUEUES_ENABLED)
	@IsString()
	@IsNotEmpty()
	REDIS_HOST: string;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(65535)
	REDIS_PORT: number = 6379;

	@IsOptional()
	@Transform(emptyToUndefined)
	@IsString()
	REDIS_PASSWORD?: string;

	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(15)
	REDIS_DB: number = 0;

	@IsOptional()
	@Matches(/^[a-z0-9-]{1,32}$/)
	REDIS_KEY_PREFIX: string = 'unect-pr-assistant';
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
