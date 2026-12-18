import { Table, type MigrationInterface, type QueryRunner } from 'typeorm';

const STATUSES = ['ACTIVE', 'ENDED'];

export class CreateProjectMembersTable1797536447540 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.createTable(
			new Table({
				name: 'project_members',
				columns: [
					{ name: 'id', type: 'uuid', isPrimary: true, primaryKeyConstraintName: 'PK_project_members' },
					{ name: 'project_id', type: 'uuid' },
					{ name: 'user_id', type: 'uuid' },
					{ name: 'status', type: 'varchar', length: '20', default: "'ACTIVE'" },
					{ name: 'started_at', type: 'timestamptz', default: 'now()' },
					{ name: 'ended_at', type: 'timestamptz', isNullable: true },
					{ name: 'created_at', type: 'timestamptz', default: 'now()' },
					{ name: 'updated_at', type: 'timestamptz', default: 'now()' },
				],
				checks: [
					{
						name: 'CHK_project_members_status',
						expression: `"status" IN (${STATUSES.map((value) => `'${value}'`).join(', ')})`,
					},
					{
						name: 'CHK_project_members_ended_at',
						expression: `("status" = 'ACTIVE' AND "ended_at" IS NULL) OR ("status" = 'ENDED' AND "ended_at" IS NOT NULL AND "ended_at" >= "started_at")`,
					},
				],
				indices: [
					{
						name: 'UQ_project_members_project_id_user_id_active',
						columnNames: ['project_id', 'user_id'],
						isUnique: true,
						where: `"status" = 'ACTIVE'`,
					},
					{ name: 'IDX_project_members_user_id', columnNames: ['user_id'] },
				],
				foreignKeys: [
					{
						name: 'FK_project_members_project',
						columnNames: ['project_id'],
						referencedTableName: 'projects',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
					{
						name: 'FK_project_members_user',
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
		await queryRunner.dropTable('project_members');
	}
}
