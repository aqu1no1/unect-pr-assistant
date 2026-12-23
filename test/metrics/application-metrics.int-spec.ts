import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { ApplicationMetrics } from '@/metrics/application-metrics.js';
import { githubRequestFailures } from '@/metrics/counters.js';
import { Project } from '@/projects/entities/project.entity.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { WebhookEventStatus } from '@/webhooks/enums/webhook-event-status.enum.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

let dataSource: DataSource;
let moduleRef: TestingModule;
let metrics: ApplicationMetrics;

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			TypeOrmModule.forRoot(createDataSourceOptions(testDatabaseEnv(loadTestEnv()))),
		],
		providers: [ApplicationMetrics],
	}).compile();
	moduleRef.useLogger(false);
	metrics = moduleRef.get(ApplicationMetrics);
});

afterAll(async () => {
	await moduleRef.close();
	await dataSource.destroy();
});

it('expõe idade da sincronização, repositório desatualizado, entregas por status e falhas do GitHub', async () => {
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: 'Projeto' }));
	await dataSource.getRepository(Repository).save([
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: '1',
			installationId: '1',
			fullName: 'acme/em-dia',
			lastSyncedAt: new Date(Date.now() - 120_000),
		}),
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: '2',
			installationId: '1',
			fullName: 'acme/atrasado',
			lastSyncedAt: new Date(Date.now() - 3_600_000),
			staleSince: new Date(),
		}),
	]);
	await dataSource.getRepository(WebhookEvent).save(
		dataSource.getRepository(WebhookEvent).create({
			deliveryId: 'entrega-1',
			event: 'pull_request',
			status: WebhookEventStatus.FAILED,
		}),
	);
	githubRequestFailures.inc({ kind: 'UNAVAILABLE' });

	const text = await metrics.metrics();

	expect(text).toMatch(/unect_repository_last_sync_age_seconds\{repository="acme\/em-dia"\} 1[12]\d/);
	expect(text).toContain('unect_repository_stale{repository="acme/atrasado"} 1');
	expect(text).toContain('unect_repository_stale{repository="acme/em-dia"} 0');
	expect(text).toContain('unect_webhook_events_recent{status="FAILED"} 1');
	expect(text).toContain('unect_github_request_failures_total{kind="UNAVAILABLE"} 1');
});
