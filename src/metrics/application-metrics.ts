import { getQueueToken } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Queue as BullQueue } from 'bullmq';
import { Gauge, Registry, collectDefaultMetrics } from 'prom-client';
import type { DataSource } from 'typeorm';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { Queue } from '@/queues/queue.enum.js';
import { githubRequestFailures, notificationDeliveryFailures } from './counters.js';

export const RECENT_WINDOW_HOURS = 24;

const QUEUE_STATES = ['waiting', 'active', 'delayed', 'failed'] as const;

type StatusTable = 'webhook_events' | 'notifications';

const STATUS_TABLES: readonly { table: StatusTable; name: string }[] = [
	{ table: 'webhook_events', name: 'unect_webhook_events_recent' },
	{ table: 'notifications', name: 'unect_notifications_recent' },
];

interface RepositorySyncRow {
	full_name: string;
	age_seconds: string | null;
	stale: boolean;
}

interface StatusCountRow {
	status: string;
	total: string;
}

@Injectable()
export class ApplicationMetrics {
	private readonly logger = new Logger(ApplicationMetrics.name);
	readonly registry = new Registry();

	private readonly lastSyncAge = new Gauge({
		name: 'unect_repository_last_sync_age_seconds',
		help: 'Segundos desde a última reconciliação concluída do repositório',
		labelNames: ['repository'] as const,
		registers: [],
		collect: () => this.safely('repositories', () => this.collectRepositories()),
	});

	private readonly stale = new Gauge({
		name: 'unect_repository_stale',
		help: '1 quando a última reconciliação do repositório falhou',
		labelNames: ['repository'] as const,
		registers: [],
		collect: () => this.safely('repositories', () => this.collectStale()),
	});

	private readonly queueJobs = new Gauge({
		name: 'unect_queue_jobs',
		help: 'Jobs por fila e estado',
		labelNames: ['queue', 'state'] as const,
		registers: [],
		collect: () => this.safely('queues', () => this.collectQueues()),
	});

	private readonly statusGauges = STATUS_TABLES.map(({ table, name }) => {
		const gauge: Gauge<'status'> = new Gauge({
			name,
			help: `Linhas de ${table} criadas nas últimas ${RECENT_WINDOW_HOURS} horas, por status`,
			labelNames: ['status'] as const,
			registers: [],
			collect: () => this.safely(table, () => this.collectStatuses(gauge, table)),
		});
		return gauge;
	});

	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly config: ConfigService<EnvironmentVariables, true>,
		private readonly moduleRef: ModuleRef,
	) {
		collectDefaultMetrics({ register: this.registry, prefix: 'unect_' });
		this.registry.registerMetric(githubRequestFailures);
		this.registry.registerMetric(notificationDeliveryFailures);
		this.registry.registerMetric(this.lastSyncAge);
		this.registry.registerMetric(this.stale);
		this.registry.registerMetric(this.queueJobs);
		for (const gauge of this.statusGauges) {
			this.registry.registerMetric(gauge);
		}
	}

	metrics(): Promise<string> {
		return this.registry.metrics();
	}

	private async safely(source: string, collect: () => Promise<void>): Promise<void> {
		try {
			await collect();
		} catch (error) {
			this.logger.warn({ source, err: error }, 'Métrica sem dados nesta coleta');
		}
	}

	private activeRepositories(): Promise<RepositorySyncRow[]> {
		return this.dataSource.query(
			`SELECT r.full_name, EXTRACT(EPOCH FROM now() - r.last_synced_at) AS age_seconds, r.stale_since IS NOT NULL AS stale
			FROM repositories r JOIN projects p ON p.id = r.project_id WHERE p.status = 'ACTIVE'`,
		);
	}

	private async collectRepositories(): Promise<void> {
		this.lastSyncAge.reset();
		for (const row of await this.activeRepositories()) {
			if (row.age_seconds !== null) {
				this.lastSyncAge.set({ repository: row.full_name }, Number(row.age_seconds));
			}
		}
	}

	private async collectStale(): Promise<void> {
		this.stale.reset();
		for (const row of await this.activeRepositories()) {
			this.stale.set({ repository: row.full_name }, row.stale ? 1 : 0);
		}
	}

	private async collectStatuses(gauge: Gauge<'status'>, table: StatusTable): Promise<void> {
		gauge.reset();
		const rows: StatusCountRow[] = await this.dataSource.query(
			`SELECT status, COUNT(*) AS total FROM ${table} WHERE created_at > now() - make_interval(hours => $1) GROUP BY status`,
			[RECENT_WINDOW_HOURS],
		);
		for (const row of rows) {
			gauge.set({ status: row.status }, Number(row.total));
		}
	}

	private async collectQueues(): Promise<void> {
		this.queueJobs.reset();
		if (!this.config.get('QUEUES_ENABLED', { infer: true })) {
			return;
		}
		for (const name of Object.values(Queue)) {
			const queue = this.moduleRef.get<BullQueue>(getQueueToken(name), { strict: false });
			const counts = await queue.getJobCounts(...QUEUE_STATES);
			for (const state of QUEUE_STATES) {
				this.queueJobs.set({ queue: name, state }, counts[state] ?? 0);
			}
		}
	}
}
