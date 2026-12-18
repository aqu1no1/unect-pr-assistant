import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const STATUSES = ['RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED'];

export class CreateWebhookEventsTable1797536450252 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'webhook_events',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_webhook_events' },
					{ name: 'delivery_id', type: 'varchar', length: '64' },
					{ name: 'event', type: 'varchar', length: '50' },
					{ name: 'action', type: 'varchar', length: '50', isNullable: true },
					{ name: 'status', type: 'varchar', length: '20', default: "'RECEIVED'" },
					{ name: 'processed_at', type: 'timestamptz', isNullable: true },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_webhook_events_delivery_id', columnNames: ['delivery_id'] }],
				checks: [
					{
						name: 'CHK_webhook_events_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
				],
				indices: [{ name: 'IDX_webhook_events_created_at', columnNames: ['created_at'] }],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('webhook_events');
	}
}
