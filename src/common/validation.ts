import { ValidateIf } from 'class-validator';

export function IsOmittable(): PropertyDecorator {
	return ValidateIf((_object: object, value: unknown) => value !== undefined);
}
