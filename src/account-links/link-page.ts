import { AccountLinkRefusal } from './enums/account-link-refusal.enum.js';

export type LinkOutcome =
	| { status: 'confirm'; token: string; telegramUserId: string; githubLogin: string }
	| { status: 'linked' }
	| { status: 'refused'; reason: AccountLinkRefusal };

export const LINK_PAGE_HEADERS = {
	'cache-control': 'no-store',
	'content-security-policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
	'referrer-policy': 'no-referrer',
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
};

const ASK_NEW_LINK = 'Mande /vincular ao bot para receber outro link.';
const NOT_ALLOWED = 'Esta conta do GitHub não está liberada. Fale com o gerente do projeto.';

const REFUSAL_MESSAGES: Record<AccountLinkRefusal, string> = {
	[AccountLinkRefusal.INVALID_STATE]: `Este link é inválido ou já foi usado. ${ASK_NEW_LINK}`,
	[AccountLinkRefusal.EXPIRED]: `Este link expirou. ${ASK_NEW_LINK}`,
	[AccountLinkRefusal.DENIED]: `A autorização no GitHub foi cancelada. ${ASK_NEW_LINK}`,
	[AccountLinkRefusal.GITHUB_UNAVAILABLE]: `Não foi possível confirmar sua conta no GitHub. ${ASK_NEW_LINK}`,
	[AccountLinkRefusal.UNKNOWN_USER]: NOT_ALLOWED,
	[AccountLinkRefusal.INACTIVE_USER]: NOT_ALLOWED,
	[AccountLinkRefusal.ALREADY_LINKED]:
		'Uma destas contas já está vinculada. Mande /desvincular pelo Telegram vinculado antes de tentar de novo.',
};

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: string): string {
	return value.replaceAll(/[&<>"']/g, (character) => ESCAPES[character]);
}

function page(title: string, body: string): string {
	return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body><h1>${title}</h1>${body}</body>
</html>`;
}

export function renderLinkPage(outcome: LinkOutcome): string {
	switch (outcome.status) {
		case 'linked':
			return page('Conta vinculada', '<p>Pronto. Você já pode voltar ao Telegram.</p>');
		case 'refused':
			return page('Conta não vinculada', `<p>${REFUSAL_MESSAGES[outcome.reason]}</p>`);
		case 'confirm':
			return page(
				'Confirmar vinculação',
				`<p>GitHub: <strong>${escapeHtml(outcome.githubLogin)}</strong></p>
<p>ID do Telegram: <strong>${escapeHtml(outcome.telegramUserId)}</strong></p>
<p>Só confirme se foi você quem mandou /vincular ao bot agora. Se outra pessoa enviou este link, feche a página: os avisos e as consultas da sua conta iriam para o Telegram dela.</p>
<form method="post" action="confirm"><input type="hidden" name="token" value="${escapeHtml(outcome.token)}"><button type="submit">Confirmar</button></form>`,
			);
	}
}
