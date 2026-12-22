import {
	Column,
	CreateDateColumn,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	PrimaryColumn,
	Unique,
	type Relation,
} from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { User } from '@/users/entities/user.entity.js';

@Entity({ name: 'account_link_requests' })
@Unique('UQ_account_link_requests_telegram_user_id', ['telegramUserId'])
@Unique('UQ_account_link_requests_state_hash', ['stateHash'])
@Unique('UQ_account_link_requests_confirmation_hash', ['confirmationHash'])
@Index('IDX_account_link_requests_user_id', ['userId'])
@Index('IDX_account_link_requests_expires_at', ['expiresAt'])
export class AccountLinkRequest {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_account_link_requests' })
	id: string = uuidv7();

	@Column({ name: 'telegram_user_id', type: 'bigint' })
	telegramUserId: string;

	@Column({ name: 'state_hash', type: 'varchar', length: 64 })
	stateHash: string;

	@Column({ name: 'confirmation_hash', type: 'varchar', length: 64, nullable: true })
	confirmationHash: string | null;

	@Column({ name: 'user_id', type: 'uuid', nullable: true })
	userId: string | null;

	@ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true })
	@JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_account_link_requests_user' })
	user: Relation<User> | null;

	@Column({ name: 'expires_at', type: 'timestamptz' })
	expiresAt: Date;

	@Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
	consumedAt: Date | null;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;
}
