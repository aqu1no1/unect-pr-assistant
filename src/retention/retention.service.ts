import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import type { RetentionHandler } from './retention-handler.port.js';

export const RETENTION_BATCH_SIZE = 1_000;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionResult {
	webhookEvents: number;
	notifications: number;
	closedPullRequests: number;
	resolvedPendingActions: number;
	auditLogs: number;
	accountLinkRequests: number;
}

interface PurgeTarget {
	key: keyof RetentionResult;
	table: string;
	where: string;
	parameters: (now: Date) => unknown[];
}

@Injectable()
export class RetentionService implements RetentionHandler {
	private readonly logger = new Logger(RetentionService.name);

	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async purge(now = new Date()): Promise<RetentionResult> {
		const result: RetentionResult = {
			webhookEvents: 0,
			notifications: 0,
			closedPullRequests: 0,
			resolvedPendingActions: 0,
			auditLogs: 0,
			accountLinkRequests: 0,
		};
		for (const target of this.targets()) {
			result[target.key] = await this.purgeInBatches(target, now);
		}
		this.logger.log({ ...result }, 'Retenção aplicada');
		return result;
	}

	private targets(): PurgeTarget[] {
		const cutoff = (variable: keyof EnvironmentVariables & `RETENTION_${string}_DAYS`) => (now: Date) =>
			new Date(now.getTime() - Number(this.config.get(variable, { infer: true })) * DAY_MS);
		const webhookCutoff = cutoff('RETENTION_WEBHOOK_EVENTS_DAYS');
		const notificationCutoff = cutoff('RETENTION_NOTIFICATIONS_DAYS');
		const closedCutoff = cutoff('RETENTION_CLOSED_PRS_DAYS');
		const auditCutoff = cutoff('RETENTION_AUDIT_LOGS_DAYS');
		return [
			{
				key: 'webhookEvents',
				table: 'webhook_events',
				where: 'created_at < $1',
				parameters: (now) => [webhookCutoff(now)],
			},
			{
				key: 'notifications',
				table: 'notifications',
				where: 'created_at < $1 AND status <> $2',
				parameters: (now) => [notificationCutoff(now), NotificationStatus.PENDING],
			},
			{
				key: 'closedPullRequests',
				table: 'pull_requests',
				where: 'state <> $1 AND closed_at < $2',
				parameters: (now) => [PullRequestState.OPEN, closedCutoff(now)],
			},
			{
				key: 'resolvedPendingActions',
				table: 'pending_actions',
				where: 'status <> $1 AND resolved_at < $2',
				parameters: (now) => [PendingActionStatus.OPEN, closedCutoff(now)],
			},
			{
				key: 'auditLogs',
				table: 'audit_logs',
				where: 'created_at < $1',
				parameters: (now) => [auditCutoff(now)],
			},
			{
				key: 'accountLinkRequests',
				table: 'account_link_requests',
				where: 'expires_at < $1 OR consumed_at IS NOT NULL',
				parameters: (now) => [now],
			},
		];
	}

	private async purgeInBatches({ table, where, parameters }: PurgeTarget, now: Date): Promise<number> {
		const values = parameters(now);
		let total = 0;
		for (;;) {
			const deleted: unknown[] = (
				await this.dataSource.query(
					`DELETE FROM "${table}" WHERE id IN (SELECT id FROM "${table}" WHERE ${where} LIMIT ${RETENTION_BATCH_SIZE}) RETURNING id`,
					values,
				)
			)[0];
			const count = Array.isArray(deleted) ? deleted.length : 0;
			total += count;
			if (count < RETENTION_BATCH_SIZE) {
				return total;
			}
		}
	}
}
