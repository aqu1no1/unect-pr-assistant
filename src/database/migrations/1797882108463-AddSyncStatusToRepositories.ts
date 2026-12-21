import { TableColumn, type MigrationInterface, type QueryRunner } from 'typeorm';

const REPOSITORIES = 'repositories';

export class AddSyncStatusToRepositories1797882108463 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.addColumns(REPOSITORIES, [
			new TableColumn({ name: 'last_synced_at', type: 'timestamptz', isNullable: true }),
			new TableColumn({ name: 'stale_since', type: 'timestamptz', isNullable: true }),
		]);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropColumns(REPOSITORIES, ['stale_since', 'last_synced_at']);
	}
}
