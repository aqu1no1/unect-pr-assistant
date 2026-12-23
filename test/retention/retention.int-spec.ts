import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { AccountLinkRequest } from '@/account-links/entities/account-link-request.entity.js';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { AuditAction } from '@/audit/enums/audit-action.enum.js';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { RETENTION_BATCH_SIZE, RetentionService } from '@/retention/retention.service.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { saveNotification, seedAccessFixture, type AccessFixture } from '@test/auth/access-fixtures.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const DAY_MS = 24 * 60 * 60 * 1000;

let dataSource: DataSource;
let moduleRef: TestingModule;
let retention: RetentionService;
let fixture: AccessFixture;

function daysAgo(days: number): Date {
	return new Date(Date.now() - days * DAY_MS);
}

async function backdate(table: string, id: string, column: string, date: Date): Promise<void> {
	await dataSource.query(`UPDATE "${table}" SET "${column}" = $1 WHERE id = $2`, [date, id]);
}

async function saveWebhookEvents(count: number, createdAt: Date): Promise<void> {
	await dataSource.query(
		`INSERT INTO webhook_events (id, delivery_id, event, status, created_at)
		SELECT gen_random_uuid(), $3 || n, 'pull_request', 'PROCESSED', $1 FROM generate_series(1, $2) n`,
		[createdAt, count, `entrega-${createdAt.getTime()}-`],
	);
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			TypeOrmModule.forRoot(createDataSourceOptions(testDatabaseEnv(loadTestEnv()))),
		],
		providers: [RetentionService],
	}).compile();
	moduleRef.useLogger(false);
	retention = moduleRef.get(RetentionService);
	fixture = await seedAccessFixture(dataSource);
});

afterAll(async () => {
	await moduleRef.close();
	await dataSource.destroy();
});

it('remove só o que passou do prazo e é idempotente', async () => {
	await saveWebhookEvents(RETENTION_BATCH_SIZE + 5, daysAgo(31));
	await saveWebhookEvents(1, daysAgo(1));

	const oldSent = await saveNotification(dataSource, fixture.a.pendingAction, fixture.member);
	await dataSource.getRepository(Notification).update({ id: oldSent.id }, { status: NotificationStatus.SENT });
	await backdate('notifications', oldSent.id, 'created_at', daysAgo(91));
	const oldPending = await saveNotification(dataSource, fixture.a.pendingAction, fixture.member);
	await backdate('notifications', oldPending.id, 'created_at', daysAgo(91));

	const [oldClosed, recentClosed] = fixture.b.pullRequests;
	await dataSource
		.getRepository(PullRequest)
		.update({ id: oldClosed.id }, { state: PullRequestState.MERGED, closedAt: daysAgo(181) });
	await dataSource
		.getRepository(PullRequest)
		.update({ id: recentClosed.id }, { state: PullRequestState.CLOSED, closedAt: daysAgo(10) });
	await dataSource
		.getRepository(PendingAction)
		.update({ id: fixture.c.pendingAction.id }, { status: PendingActionStatus.RESOLVED, resolvedAt: daysAgo(200) });

	const oldAudit = await dataSource.getRepository(AuditLog).save(
		dataSource.getRepository(AuditLog).create({
			action: AuditAction.USER_CREATED,
			resourceType: 'user',
			resourceId: fixture.member.id,
			metadata: {},
		}),
	);
	await backdate('audit_logs', oldAudit.id, 'created_at', daysAgo(366));
	await dataSource.getRepository(AuditLog).save(
		dataSource.getRepository(AuditLog).create({
			action: AuditAction.USER_UPDATED,
			resourceType: 'user',
			resourceId: fixture.member.id,
			metadata: {},
		}),
	);

	const links = dataSource.getRepository(AccountLinkRequest);
	await links.save([
		links.create({ telegramUserId: '1', stateHash: 'a'.repeat(64), expiresAt: daysAgo(1) }),
		links.create({
			telegramUserId: '2',
			stateHash: 'b'.repeat(64),
			expiresAt: new Date(Date.now() + 60_000),
			consumedAt: new Date(),
		}),
		links.create({ telegramUserId: '3', stateHash: 'c'.repeat(64), expiresAt: new Date(Date.now() + 60_000) }),
	]);

	expect(await retention.purge()).toEqual({
		webhookEvents: RETENTION_BATCH_SIZE + 5,
		notifications: 1,
		closedPullRequests: 1,
		resolvedPendingActions: 1,
		auditLogs: 1,
		accountLinkRequests: 2,
	});

	expect(await dataSource.getRepository(WebhookEvent).count()).toBe(1);
	expect(await dataSource.getRepository(Notification).findOneBy({ id: oldPending.id })).not.toBeNull();
	expect(await dataSource.getRepository(PullRequest).findOneBy({ id: oldClosed.id })).toBeNull();
	expect(await dataSource.getRepository(PullRequest).findOneBy({ id: recentClosed.id })).not.toBeNull();
	expect(await dataSource.getRepository(PendingAction).findOneBy({ id: fixture.c.pendingAction.id })).toBeNull();
	expect(await dataSource.getRepository(AuditLog).count()).toBe(1);
	expect(await links.find({ select: { telegramUserId: true } })).toEqual([
		expect.objectContaining({ telegramUserId: '3' }),
	]);

	expect(await retention.purge()).toEqual({
		webhookEvents: 0,
		notifications: 0,
		closedPullRequests: 0,
		resolvedPendingActions: 0,
		auditLogs: 0,
		accountLinkRequests: 0,
	});
});
