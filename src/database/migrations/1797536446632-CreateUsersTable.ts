import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const ROLES = ['MEMBER', 'DEVELOPMENT_MANAGER', 'PROJECT_DIRECTOR'];
const STATUSES = ['ACTIVE', 'INACTIVE'];

export class CreateUsersTable1797536446632 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'users',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_users' },
					{ name: 'name', type: 'varchar', length: '120' },
					{ name: 'role', type: 'varchar', length: '30' },
					{ name: 'status', type: 'varchar', length: '20', default: "'ACTIVE'" },
					{ name: 'github_user_id', type: 'bigint', isNullable: true },
					{ name: 'github_login', type: 'varchar', length: '39', isNullable: true },
					{ name: 'telegram_user_id', type: 'bigint', isNullable: true },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				uniques: [
					{ name: 'UQ_users_github_user_id', columnNames: ['github_user_id'] },
					{ name: 'UQ_users_telegram_user_id', columnNames: ['telegram_user_id'] },
				],
				checks: [
					{
						name: 'CHK_users_role',
						expression: `"role" IN (${ROLES.map((value) => `'${value}'`).join(', ')})`,
					},
					{
						name: 'CHK_users_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropTable('users');
	}
}
