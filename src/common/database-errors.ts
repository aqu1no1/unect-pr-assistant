import { BadRequestException, ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';

function codeOf(error: unknown): unknown {
	if (!(error instanceof QueryFailedError)) {
		return undefined;
	}
	const driverError: unknown = error.driverError;
	return typeof driverError === 'object' && driverError !== null && 'code' in driverError
		? driverError.code
		: undefined;
}

export function isUniqueViolation(error: unknown): boolean {
	return codeOf(error) === UNIQUE_VIOLATION;
}

export async function translateConstraintErrors<T>(action: () => Promise<T>): Promise<T> {
	try {
		return await action();
	} catch (error) {
		const code = codeOf(error);
		if (code === UNIQUE_VIOLATION) {
			throw new ConflictException();
		}
		if (code === FOREIGN_KEY_VIOLATION || code === CHECK_VIOLATION || code === NOT_NULL_VIOLATION) {
			throw new BadRequestException();
		}
		throw error;
	}
}
