import { TableCheck, TableColumn, type MigrationInterface, type QueryRunner } from 'typeorm';

const TABLE = 'notifications';
const STATUS_CHECK = 'CHK_notifications_status';
const KIND_CHECK = 'CHK_notifications_kind';
const PREVIOUS_STATUSES = ['PENDING', 'SENT', 'FAILED', 'UNKNOWN'];
const STATUSES = [...PREVIOUS_STATUSES, 'ACCEPTED', 'CANCELLED'];
const KINDS = ['NOTICE', 'REMINDER', 'ESCALATION'];

function inList(column: string, values: string[]): string {
	return `"${column}" IN (${values.map((value) => `'${value}'`).join(', ')})`;
}

export class AddKindToNotifications1797969914606 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.addColumn(
			TABLE,
			new TableColumn({ name: 'kind', type: 'varchar', length: '20', default: "'NOTICE'" }),
		);
		await queryRunner.createCheckConstraint(
			TABLE,
			new TableCheck({ name: KIND_CHECK, expression: inList('kind', KINDS) }),
		);
		await queryRunner.dropCheckConstraint(TABLE, STATUS_CHECK);
		await queryRunner.createCheckConstraint(
			TABLE,
			new TableCheck({ name: STATUS_CHECK, expression: inList('status', STATUSES) }),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`UPDATE "notifications" SET "status" = 'SENT' WHERE "status" = 'ACCEPTED'`);
		await queryRunner.query(`UPDATE "notifications" SET "status" = 'FAILED' WHERE "status" = 'CANCELLED'`);
		await queryRunner.dropCheckConstraint(TABLE, STATUS_CHECK);
		await queryRunner.createCheckConstraint(
			TABLE,
			new TableCheck({ name: STATUS_CHECK, expression: inList('status', PREVIOUS_STATUSES) }),
		);
		await queryRunner.dropCheckConstraint(TABLE, KIND_CHECK);
		await queryRunner.dropColumn(TABLE, 'kind');
	}
}
