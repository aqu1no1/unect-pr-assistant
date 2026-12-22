import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { NotificationKind } from './enums/notification-kind.enum.js';

export const MAX_TITLE_LENGTH = 120;

const HOUR_MS = 60 * 60 * 1000;
const WORD_JOINER = '\u2060';

const HEADINGS: Record<NotificationKind, string> = {
	[NotificationKind.NOTICE]: 'Nova pendência',
	[NotificationKind.REMINDER]: 'Lembrete: pendência com prazo vencido',
	[NotificationKind.ESCALATION]: 'Escalonamento: pendência aberta além do limite',
};

const ACTION_LABELS: Record<PendingActionType, string> = {
	[PendingActionType.REVIEW]: 'Review pendente',
	[PendingActionType.CHANGES]: 'Correção pedida na review',
	[PendingActionType.CONFLICT]: 'Conflito com a branch de destino',
	[PendingActionType.FAILING_CHECKS]: 'Check obrigatório falhando',
	[PendingActionType.MERGE]: 'Merge pendente: aprovado, checks verdes e regras da branch verificadas',
};

export interface NotificationMessageInput {
	kind: NotificationKind;
	type: PendingActionType;
	projectName: string;
	repositoryFullName: string;
	pullRequestNumber: number;
	pullRequestTitle: string | null;
	pendingSince: Date;
	now: Date;
}

export function escapeTelegramHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll('@', `@${WORD_JOINER}`);
}

function truncate(value: string, length: number): string {
	return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

export function formatElapsed(since: Date, now: Date): string {
	const hours = Math.floor(Math.max(0, now.getTime() - since.getTime()) / HOUR_MS);
	if (hours < 1) {
		return 'menos de 1 hora';
	}
	if (hours < 48) {
		return hours === 1 ? '1 hora' : `${hours} horas`;
	}
	return `${Math.floor(hours / 24)} dias`;
}

export function pullRequestUrl(repositoryFullName: string, number: number): string {
	const path = repositoryFullName.split('/').map(encodeURIComponent).join('/');
	return `https://github.com/${path}/pull/${number}`;
}

export function buildNotificationText(input: NotificationMessageInput): string {
	const lines = [
		`<b>${HEADINGS[input.kind]}</b>`,
		`Projeto: ${escapeTelegramHtml(input.projectName)}`,
		`Repositório: ${escapeTelegramHtml(input.repositoryFullName)}`,
		`PR: #${input.pullRequestNumber}`,
	];
	if (input.pullRequestTitle !== null) {
		lines.push(`Título: ${escapeTelegramHtml(truncate(input.pullRequestTitle, MAX_TITLE_LENGTH))}`);
	}
	lines.push(
		`Pendência: ${ACTION_LABELS[input.type]}`,
		`Em aberto há: ${formatElapsed(input.pendingSince, input.now)}`,
		`<a href="${escapeTelegramHtml(pullRequestUrl(input.repositoryFullName, input.pullRequestNumber))}">Abrir no GitHub</a>`,
	);
	return lines.join('\n');
}
