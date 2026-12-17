import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

export class CreateAuditLogsTable1797536450703 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'audit_logs',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_audit_logs' },
					{ name: 'actor_user_id', type: 'uuid', isNullable: true },
					{ name: 'action', type: 'varchar', length: '100' },
					{ name: 'resource_type', type: 'varchar', length: '50' },
					{ name: 'resource_id', type: 'varchar', length: '64', isNullable: true },
					{ name: 'metadata', type: 'jsonb', default: "'{}'" },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
				],
				indices: [
					{ name: 'IDX_audit_logs_actor_user_id', columnNames: ['actor_user_id'] },
					{ name: 'IDX_audit_logs_resource_type_resource_id', columnNames: ['resource_type', 'resource_id'] },
					{ name: 'IDX_audit_logs_created_at', columnNames: ['created_at'] },
				],
				foreignKeys: [
					{
						name: 'FK_audit_logs_actor_user',
						columnNames: ['actor_user_id'],
						referencedTableName: 'users',
						referencedColumnNames: ['id'],
						onDelete: 'SET NULL',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('audit_logs');
	}
}
