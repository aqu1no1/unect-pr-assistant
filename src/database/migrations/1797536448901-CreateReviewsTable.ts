import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const STATES = ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED'];

export class CreateReviewsTable1797536448901 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'reviews',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_reviews' },
					{ name: 'pull_request_id', type: 'uuid' },
					{ name: 'reviewer_github_user_id', type: 'bigint' },
					{ name: 'reviewer_login', type: 'varchar', length: '39' },
					{ name: 'cycle', type: 'integer' },
					{ name: 'state', type: 'varchar', length: '20' },
					{ name: 'commit_id', type: 'varchar', length: '64' },
					{ name: 'submitted_at', type: 'timestamptz' },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [
					{
						name: 'UQ_reviews_pull_request_id_reviewer_github_user_id_cycle',
						columnNames: ['pull_request_id', 'reviewer_github_user_id', 'cycle'],
					},
				],
				checks: [
					{
						name: 'CHK_reviews_state',
						expression: `"state" IN (${STATES.map((value) => `'${value}'`).join(', ')})`,
					},
					{ name: 'CHK_reviews_cycle', expression: `"cycle" >= 1` },
				],
				foreignKeys: [
					{
						name: 'FK_reviews_pull_request',
						columnNames: ['pull_request_id'],
						referencedTableName: 'pull_requests',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('reviews');
	}
}
