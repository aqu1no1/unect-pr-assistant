import { TableColumn, TableForeignKey, type MigrationInterface, type QueryRunner } from 'typeorm';

const WEBHOOK_EVENTS = 'webhook_events';
const PULL_REQUESTS = 'pull_requests';
const REPOSITORY_FK = 'FK_webhook_events_repository';

export class AddPullRequestTargetToWebhookEvents1797879995126 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.addColumns(WEBHOOK_EVENTS, [
			new TableColumn({ name: 'repository_id', type: 'uuid', isNullable: true }),
			new TableColumn({ name: 'pull_request_number', type: 'integer', isNullable: true }),
			new TableColumn({ name: 'head_sha', type: 'varchar', length: '64', isNullable: true }),
		]);
		await queryRunner.createForeignKey(
			WEBHOOK_EVENTS,
			new TableForeignKey({
				name: REPOSITORY_FK,
				columnNames: ['repository_id'],
				referencedTableName: 'repositories',
				referencedColumnNames: ['id'],
				onDelete: 'SET NULL',
			}),
		);
		await queryRunner.addColumn(
			PULL_REQUESTS,
			new TableColumn({ name: 'github_updated_at', type: 'timestamptz', isNullable: true }),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropColumn(PULL_REQUESTS, 'github_updated_at');
		await queryRunner.dropForeignKey(WEBHOOK_EVENTS, REPOSITORY_FK);
		await queryRunner.dropColumns(WEBHOOK_EVENTS, ['head_sha', 'pull_request_number', 'repository_id']);
	}
}
