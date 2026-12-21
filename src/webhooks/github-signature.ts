import { createHmac, timingSafeEqual } from 'node:crypto';

const SIGNATURE_PREFIX = 'sha256=';
const SIGNATURE = /^sha256=[0-9a-f]{64}$/;

export function signGithubPayload(rawBody: Buffer, secret: string): string {
	return `${SIGNATURE_PREFIX}${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

export function isValidGithubSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
	if (header === undefined || !SIGNATURE.test(header)) {
		return false;
	}
	const expected = createHmac('sha256', secret).update(rawBody).digest();
	const received = Buffer.from(header.slice(SIGNATURE_PREFIX.length), 'hex');
	return received.length === expected.length && timingSafeEqual(received, expected);
}
