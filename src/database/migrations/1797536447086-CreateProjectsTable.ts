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
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_projects_name', columnNames: ['name'] }],
				checks: [
					{
						name: 'CHK_projects_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('projects');
	}
}
