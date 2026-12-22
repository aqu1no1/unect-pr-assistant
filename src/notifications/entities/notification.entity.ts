import {
	Check,
	Column,
	CreateDateColumn,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	PrimaryColumn,
	Unique,
	UpdateDateColumn,
	type Relation,
} from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inValues } from '@/database/check-expression.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { NotificationKind } from '@/notifications/enums/notification-kind.enum.js';
import { NotificationStatus } from '@/notifications/enums/notification-status.enum.js';

@Entity({ name: 'notifications' })
@Unique('UQ_notifications_dedup_key', ['dedupKey'])
@Index('IDX_notifications_pending_action_id', ['pendingActionId'])
@Index('IDX_notifications_recipient_user_id', ['recipientUserId'])
@Index('IDX_notifications_created_at', ['createdAt'])
@Check('CHK_notifications_status', inValues('status', Object.values(NotificationStatus)))
@Check('CHK_notifications_kind', inValues('kind', Object.values(NotificationKind)))
@Check('CHK_notifications_attempts', `"attempts" >= 0`)
export class Notification {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_notifications' })
	id: string = uuidv7();

	@Column({ name: 'pending_action_id', type: 'uuid' })
	pendingActionId: string;

	@ManyToOne(() => PendingAction, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'pending_action_id', foreignKeyConstraintName: 'FK_notifications_pending_action' })
	pendingAction: Relation<PendingAction>;

	@Column({ name: 'recipient_user_id', type: 'uuid' })
	recipientUserId: string;

	@ManyToOne(() => User, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'recipient_user_id', foreignKeyConstraintName: 'FK_notifications_recipient_user' })
	recipientUser: Relation<User>;

	@Column({ name: 'kind', type: 'varchar', length: 20, default: NotificationKind.NOTICE })
	kind: NotificationKind;

	@Column({ name: 'status', type: 'varchar', length: 20, default: NotificationStatus.PENDING })
	status: NotificationStatus;

	@Column({ name: 'dedup_key', type: 'varchar', length: 128 })
	dedupKey: string;

	@Column({ name: 'attempts', type: 'integer', default: 0 })
	attempts: number;

	@Column({ name: 'last_error_code', type: 'varchar', length: 100, nullable: true })
	lastErrorCode: string | null;

	@Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
	sentAt: Date | null;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
