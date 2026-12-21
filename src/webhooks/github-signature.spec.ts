import { isValidGithubSignature, signGithubPayload } from './github-signature.js';

const SECRET = 'segredo-de-teste';
const body = Buffer.from('{"action":"opened","number":1}');

describe('isValidGithubSignature', () => {
	it('aceita a assinatura do exemplo da documentação do GitHub', () => {
		expect(
			isValidGithubSignature(
				Buffer.from('Hello, World!'),
				'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17',
				"It's a Secret to Everybody",
			),
		).toBe(true);
	});

	it('aceita o corpo assinado com o mesmo segredo', () => {
		expect(isValidGithubSignature(body, signGithubPayload(body, SECRET), SECRET)).toBe(true);
	});

	it('recusa o corpo assinado com outro segredo', () => {
		expect(isValidGithubSignature(body, signGithubPayload(body, 'outro-segredo'), SECRET)).toBe(false);
	});

	it('recusa o mesmo JSON com bytes diferentes', () => {
		const reformatted = Buffer.from('{ "action": "opened", "number": 1 }');

		expect(isValidGithubSignature(reformatted, signGithubPayload(body, SECRET), SECRET)).toBe(false);
	});

	it.each([
		['ausente', undefined],
		['vazia', ''],
		['sem prefixo', 'a'.repeat(64)],
		['curta', 'sha256=abc'],
		['com caractere fora do hexadecimal', `sha256=${'z'.repeat(64)}`],
		['em SHA-1', `sha1=${'a'.repeat(40)}`],
	])('recusa assinatura %s', (_label, header) => {
		expect(isValidGithubSignature(body, header, SECRET)).toBe(false);
	});
});
