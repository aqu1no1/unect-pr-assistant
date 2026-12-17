import { inValues } from './check-expression.js';

describe('inValues', () => {
	it('monta a expressão IN com a coluna entre aspas duplas e os valores entre aspas simples', () => {
		expect(inValues('status', ['ACTIVE', 'INACTIVE'])).toBe(`"status" IN ('ACTIVE', 'INACTIVE')`);
	});
});
