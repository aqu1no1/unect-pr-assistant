import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const STATES = ['OPEN', 'CLOSED', 'MERGED'];

export class CreatePullRequestsTable1797536448447 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'pull_requests',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_pull_requests' },
					{ name: 'repository_id', type: 'uuid' },
					{ name: 'number', type: 'integer' },
					{ name: 'title', type: 'varchar', length: '256' },
					{ name: 'author_github_user_id', type: 'bigint' },
					{ name: 'author_login', type: 'varchar', length: '39' },
					{ name: 'state', type: 'varchar', length: '20' },
					{ name: 'draft', type: 'boolean', default: 'false' },
					{ name: 'head_sha', type: 'varchar', length: '64' },
					{ name: 'mergeable', type: 'boolean', isNullable: true },
					{ name: 'opened_at', type: 'timestamptz' },
					{ name: 'closed_at', type: 'timestamptz', isNullable: true },
					{ name: 'merged_at', type: 'timestamptz', isNullable: true },
					{ name: 'last_synced_at', type: 'timestamptz' },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [{ name: 'UQ_pull_requests_repository_id_number', columnNames: ['repository_id', 'number'] }],
				checks: [
					{
						name: 'CHK_pull_requests_state',
						expression: `"state" IN (${STATES.map((value) => `'${value}'`).join(', ')})`,
					},
					{ name: 'CHK_pull_requests_number', expression: `"number" > 0` },
				],
				indices: [
					{ name: 'IDX_pull_requests_state', columnNames: ['state'] },
					{ name: 'IDX_pull_requests_closed_at', columnNames: ['closed_at'] },
				],
				foreignKeys: [
					{
						name: 'FK_pull_requests_repository',
						columnNames: ['repository_id'],
						referencedTableName: 'repositories',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('pull_requests');
	}
}
