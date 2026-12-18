import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

export class CreateRepositoriesTable1797536447998 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'repositories',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_repositories' },
					{ name: 'project_id', type: 'uuid' },
					{ name: 'github_repository_id', type: 'bigint' },
					{ name: 'installation_id', type: 'bigint' },
					{ name: 'full_name', type: 'varchar', length: '140' },
					{ name: 'required_checks', type: 'varchar', length: '255', isArray: true, default: "'{}'" },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_repositories_github_repository_id', columnNames: ['github_repository_id'] }],
				checks: [
					{
						name: 'CHK_repositories_required_checks',
						expression: `cardinality("required_checks") <= 50`,
					},
				],
				indices: [
					{ name: 'IDX_repositories_project_id', columnNames: ['project_id'] },
					{ name: 'IDX_repositories_full_name', columnNames: ['full_name'] },
				],
				foreignKeys: [
					{
						name: 'FK_repositories_project',
						columnNames: ['project_id'],
						referencedTableName: 'projects',
						referencedColumnNames: ['id'],
						onDelete: 'RESTRICT',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('repositories');
	}
}
