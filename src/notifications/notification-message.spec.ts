import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { NotificationKind } from './enums/notification-kind.enum.js';
import {
	buildNotificationText,
	escapeTelegramHtml,
	formatElapsed,
	MAX_TITLE_LENGTH,
	type NotificationMessageInput,
} from './notification-message.js';

const input: NotificationMessageInput = {
	kind: NotificationKind.NOTICE,
	type: PendingActionType.REVIEW,
	projectName: 'Projeto <A>',
	repositoryFullName: 'acme/repo',
	pullRequestNumber: 7,
	pullRequestTitle: null,
	pendingSince: new Date('2026-12-21T09:00:00Z'),
	now: new Date('2026-12-21T14:00:00Z'),
};

describe('buildNotificationText', () => {
	it('traz projeto, repositório, número, tipo, tempo em aberto e link', () => {
		const text = buildNotificationText(input);

		expect(text).toContain('Projeto: Projeto &lt;A&gt;');
		expect(text).toContain('Repositório: acme/repo');
		expect(text).toContain('PR: #7');
		expect(text).toContain('Pendência: Review pendente');
		expect(text).toContain('Em aberto há: 5 horas');
		expect(text).toContain('<a href="https://github.com/acme/repo/pull/7">Abrir no GitHub</a>');
	});

	it('não mostra o título quando o projeto não permite', () => {
		expect(buildNotificationText(input)).not.toContain('Título');
	});

	it('escapa e trunca o título para não virar marcação nem menção', () => {
		const text = buildNotificationText({
			...input,
			pullRequestTitle: `<b>urgente</b> @pessoa ${'x'.repeat(200)}`,
		});
		const title = text.split('\n').find((line) => line.startsWith('Título: ')) ?? '';

		expect(title).toContain('&lt;b&gt;urgente&lt;/b&gt;');
		expect(title).not.toContain('@pessoa');
		expect(title).toContain('@\u2060pessoa');
		expect(title.endsWith('…')).toBe(true);
		expect(title.length).toBeLessThan(MAX_TITLE_LENGTH + 40);
	});

	it('descreve o merge só como aprovado e com requisitos verificados', () => {
		const text = buildNotificationText({ ...input, type: PendingActionType.MERGE });

		expect(text).toContain('aprovado, checks verdes e regras da branch verificadas');
	});

	it.each([
		[NotificationKind.REMINDER, 'Lembrete'],
		[NotificationKind.ESCALATION, 'Escalonamento'],
	])('identifica o %s', (kind, heading) => {
		expect(buildNotificationText({ ...input, kind }).split('\n')[0]).toContain(heading);
	});
});

describe('formatElapsed', () => {
	it.each([
		[10, 'menos de 1 hora'],
		[60, '1 hora'],
		[47 * 60, '47 horas'],
		[72 * 60, '3 dias'],
	])('%i minutos viram "%s"', (minutes, expected) => {
		const now = new Date('2026-12-21T09:00:00Z');

		expect(formatElapsed(new Date(now.getTime() - minutes * 60_000), now)).toBe(expected);
	});
});

describe('escapeTelegramHtml', () => {
	it('escapa os caracteres do modo HTML', () => {
		expect(escapeTelegramHtml(`a & b "c"`)).toBe('a &amp; b &quot;c&quot;');
	});
});
