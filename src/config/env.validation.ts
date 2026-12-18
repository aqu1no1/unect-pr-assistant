import 'reflect-metadata';
import { plainToInstance, Type } from 'class-transformer';
import {
	IsEnum,
	IsIn,
	IsInt,
	IsNotEmpty,
	IsOptional,
	IsString,
	Max,
	Min,
	validateSync,
	type ValidationError,
} from 'class-validator';
import { Environment } from './environment.enum.js';
import { LOG_LEVELS, type LogLevel } from './log-level.js';

export class EnvironmentVariables {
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

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
	const variables = plainToInstance(EnvironmentVariables, config, { enableImplicitConversion: true });
	const errors = validateSync(variables, {
		skipMissingProperties: false,
		validationError: { target: false, value: false },
	});

	if (errors.length > 0) {
		throw new InvalidEnvironmentError(describeErrors(errors));
	}

	return variables;
}
