import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, Unique, UpdateDateColumn } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inValues } from '@/database/check-expression.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';

@Entity({ name: 'users' })
@Unique('UQ_users_github_user_id', ['githubUserId'])
@Unique('UQ_users_telegram_user_id', ['telegramUserId'])
@Check('CHK_users_role', inValues('role', Object.values(UserRole)))
@Check('CHK_users_status', inValues('status', Object.values(UserStatus)))
export class User {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_users' })
	id: string = uuidv7();

	@Column({ name: 'name', type: 'varchar', length: 120 })
	name: string;

	@Column({ name: 'role', type: 'varchar', length: 30 })
	role: UserRole;

	@Column({ name: 'status', type: 'varchar', length: 20, default: UserStatus.ACTIVE })
	status: UserStatus;

	@Column({ name: 'github_user_id', type: 'bigint', nullable: true })
	githubUserId: string | null;

	@Column({ name: 'github_login', type: 'varchar', length: 39, nullable: true })
	githubLogin: string | null;

	@Column({ name: 'telegram_user_id', type: 'bigint', nullable: true })
	telegramUserId: string | null;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
