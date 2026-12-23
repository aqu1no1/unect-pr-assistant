import { createHash, timingSafeEqual } from 'node:crypto';

const BEARER_PREFIX = 'Bearer ';

function digest(value: string): Buffer {
	return createHash('sha256').update(value).digest();
}

export function matchesBearerToken(header: string | undefined, expected: string): boolean {
	const value = header ?? '';
	return (
		value.startsWith(BEARER_PREFIX) && timingSafeEqual(digest(value.slice(BEARER_PREFIX.length)), digest(expected))
	);
}
