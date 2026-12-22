import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const TABLE = 'account_link_requests';

export class CreateAccountLinkRequestsTable1797882461635 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: TABLE,
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_account_link_requests' },
					{ name: 'telegram_user_id', type: 'bigint' },
					{ name: 'state_hash', type: 'varchar', length: '64' },
					{ name: 'confirmation_hash', type: 'varchar', length: '64', isNullable: true },
					{ name: 'user_id', type: 'uuid', isNullable: true },
					{ name: 'expires_at', type: 'timestamptz' },
					{ name: 'consumed_at', type: 'timestamptz', isNullable: true },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [
					{ name: 'UQ_account_link_requests_telegram_user_id', columnNames: ['telegram_user_id'] },
					{ name: 'UQ_account_link_requests_state_hash', columnNames: ['state_hash'] },
					{ name: 'UQ_account_link_requests_confirmation_hash', columnNames: ['confirmation_hash'] },
				],
				indices: [
					{ name: 'IDX_account_link_requests_user_id', columnNames: ['user_id'] },
					{ name: 'IDX_account_link_requests_expires_at', columnNames: ['expires_at'] },
				],
				foreignKeys: [
					{
						name: 'FK_account_link_requests_user',
						columnNames: ['user_id'],
						referencedTableName: 'users',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable(TABLE);
	}
}
