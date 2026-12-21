import { TableCheck, type MigrationInterface, type QueryRunner } from 'typeorm';

const TABLE = 'notifications';
const CHECK = 'CHK_notifications_status';
const PREVIOUS_STATUSES = ['PENDING', 'SENT', 'FAILED'];
const STATUSES = [...PREVIOUS_STATUSES, 'UNKNOWN'];

function statusCheck(statuses: string[]): TableCheck {
	return new TableCheck({
		name: CHECK,
		expression: `"status" IN (${statuses.map((value) => `'${value}'`).join(', ')})`,
	});
}

export class AddUnknownNotificationStatus1797620166848 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.dropCheckConstraint(TABLE, CHECK);
		await queryRunner.createCheckConstraint(TABLE, statusCheck(STATUSES));
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`UPDATE "notifications" SET "status" = 'FAILED' WHERE "status" = 'UNKNOWN'`);
		await queryRunner.dropCheckConstraint(TABLE, CHECK);
		await queryRunner.createCheckConstraint(TABLE, statusCheck(PREVIOUS_STATUSES));
	}
}
