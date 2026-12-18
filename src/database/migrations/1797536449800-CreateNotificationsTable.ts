import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const STATUSES = ['PENDING', 'SENT', 'FAILED'];

export class CreateNotificationsTable1797536449800 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'notifications',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_notifications' },
					{ name: 'pending_action_id', type: 'uuid' },
					{ name: 'recipient_user_id', type: 'uuid' },
					{ name: 'status', type: 'varchar', length: '20', default: "'PENDING'" },
					{ name: 'dedup_key', type: 'varchar', length: '128' },
					{ name: 'attempts', type: 'integer', default: '0' },
					{ name: 'last_error_code', type: 'varchar', length: '100', isNullable: true },
					{ name: 'sent_at', type: 'timestamptz', isNullable: true },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_notifications_dedup_key', columnNames: ['dedup_key'] }],
				checks: [
					{
						name: 'CHK_notifications_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
					{ name: 'CHK_notifications_attempts', expression: `"attempts" >= 0` },
				],
				indices: [
					{ name: 'IDX_notifications_pending_action_id', columnNames: ['pending_action_id'] },
					{ name: 'IDX_notifications_recipient_user_id', columnNames: ['recipient_user_id'] },
					{ name: 'IDX_notifications_created_at', columnNames: ['created_at'] },
				],
				foreignKeys: [
					{
						name: 'FK_notifications_pending_action',
						columnNames: ['pending_action_id'],
						referencedTableName: 'pending_actions',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
					{
						name: 'FK_notifications_recipient_user',
						columnNames: ['recipient_user_id'],
						referencedTableName: 'users',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('notifications');
	}
}
