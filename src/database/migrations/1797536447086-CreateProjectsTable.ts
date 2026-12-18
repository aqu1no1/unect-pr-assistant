import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const STATUSES = ['ACTIVE', 'ARCHIVED'];

export class CreateProjectsTable1797536447086 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'projects',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_projects' },
					{ name: 'name', type: 'varchar', length: '120' },
					{ name: 'status', type: 'varchar', length: '20', default: "'ACTIVE'" },
					{ name: 'required_approvals', type: 'smallint', default: 1 },
					{ name: 'merge_owner_user_id', type: 'uuid', isNullable: true },
					{ name: 'notify_team_reviews', type: 'boolean', default: false },
					{ name: 'expose_pr_title', type: 'boolean', default: false },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_projects_name', columnNames: ['name'] }],
				checks: [
					{
						name: 'CHK_projects_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
					{
						name: 'CHK_projects_required_approvals',
						expression: `"required_approvals" BETWEEN 1 AND 10`,
					},
				],
				indices: [{ name: 'IDX_projects_merge_owner_user_id', columnNames: ['merge_owner_user_id'] }],
				foreignKeys: [
					{
						name: 'FK_projects_merge_owner',
						columnNames: ['merge_owner_user_id'],
						referencedTableName: 'users',
						referencedColumnNames: ['id'],
						onDelete: 'SET NULL',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('projects');
	}
}
