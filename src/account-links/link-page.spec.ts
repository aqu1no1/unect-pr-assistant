import { AccountLinkRefusal } from './enums/account-link-refusal.enum.js';
import { renderLinkPage } from './link-page.js';

describe('renderLinkPage', () => {
	it('mostra as duas contas antes de confirmar e escapa o texto externo', () => {
		const html = renderLinkPage({
			status: 'confirm',
			token: 'token-de-confirmacao',
			telegramUserId: '555',
			githubLogin: '<script>alert(1)</script>',
		});

		expect(html).toContain('555');
		expect(html).toContain('value="token-de-confirmacao"');
		expect(html).toContain('&lt;script&gt;');
		expect(html).not.toContain('<script>');
	});

	it('não revela se a conta é desconhecida ou inativa', () => {
		expect(renderLinkPage({ status: 'refused', reason: AccountLinkRefusal.UNKNOWN_USER })).toBe(
			renderLinkPage({ status: 'refused', reason: AccountLinkRefusal.INACTIVE_USER }),
		);
	});
});
