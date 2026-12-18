import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const TYPES = ['REVIEW', 'CHANGES', 'CONFLICT', 'FAILING_CHECKS', 'MERGE'];
const STATUSES = ['OPEN', 'RESOLVED'];
const RESPONSIBLE_KINDS = ['USER', 'TEAM'];

export class CreatePendingActionsTable1797536449351 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'pending_actions',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_pending_actions' },
					{ name: 'pull_request_id', type: 'uuid' },
					{ name: 'responsible_kind', type: 'varchar', length: '10' },
					{ name: 'responsible_github_id', type: 'bigint' },
					{ name: 'responsible_user_id', type: 'uuid', isNullable: true },
					{ name: 'type', type: 'varchar', length: '30' },
					{ name: 'cycle', type: 'integer' },
					{ name: 'pending_since', type: 'timestamptz' },
					{ name: 'status', type: 'varchar', length: '20', default: "'OPEN'" },
					{ name: 'resolved_at', type: 'timestamptz', isNullable: true },
					{ name: 'dedup_key', type: 'varchar', length: '128' },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_pending_actions_dedup_key', columnNames: ['dedup_key'] }],
				checks: [
					{
						name: 'CHK_pending_actions_type',
						expression: `"type" IN (${TYPES.map((value) => `'${value}'`).join(', ')})`,
					},
					{
						name: 'CHK_pending_actions_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
					{
						name: 'CHK_pending_actions_responsible_kind',
						expression: `"responsible_kind" IN (${RESPONSIBLE_KINDS.map((value) => `'${value}'`).join(', ')})`,
					},
					{ name: 'CHK_pending_actions_cycle', expression: `"cycle" >= 1` },
					{
						name: 'CHK_pending_actions_resolved_at',
						expression: `("status" = 'OPEN' AND "resolved_at" IS NULL) OR ("status" = 'RESOLVED' AND "resolved_at" IS NOT NULL)`,
					},
				],
				indices: [
					{ name: 'IDX_pending_actions_pull_request_id_status', columnNames: ['pull_request_id', 'status'] },
					{
						name: 'IDX_pending_actions_responsible_user_id_status',
						columnNames: ['responsible_user_id', 'status'],
					},
				],
				foreignKeys: [
					{
						name: 'FK_pending_actions_pull_request',
						columnNames: ['pull_request_id'],
						referencedTableName: 'pull_requests',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
					{
						name: 'FK_pending_actions_responsible_user',
						columnNames: ['responsible_user_id'],
						referencedTableName: 'users',
						referencedColumnNames: ['id'],
						onDelete: 'SET NULL',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('pending_actions');
	}
}
