import { createLinkToken, hashLinkToken, isLinkToken } from './link-token.js';

describe('Token de vinculação', () => {
	it('gera um valor diferente a cada chamada, no formato aceito', () => {
		const first = createLinkToken();

		expect(isLinkToken(first)).toBe(true);
		expect(createLinkToken()).not.toBe(first);
	});

	it('guarda só o hash, que não contém o token', () => {
		const token = createLinkToken();

		expect(hashLinkToken(token)).toMatch(/^[0-9a-f]{64}$/);
		expect(hashLinkToken(token)).toBe(hashLinkToken(token));
		expect(hashLinkToken(token)).not.toContain(token);
	});

	it.each([[undefined], [''], ['curto'], [['a'.repeat(43)]], [`${'a'.repeat(42)}=`]])('recusa %j', (value) => {
		expect(isLinkToken(value)).toBe(false);
	});
});
