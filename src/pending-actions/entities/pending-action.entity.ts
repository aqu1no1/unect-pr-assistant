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
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';

@Entity({ name: 'pending_actions' })
@Unique('UQ_pending_actions_dedup_key', ['dedupKey'])
@Index('IDX_pending_actions_pull_request_id_status', ['pullRequestId', 'status'])
@Index('IDX_pending_actions_responsible_user_id_status', ['responsibleUserId', 'status'])
@Check('CHK_pending_actions_type', inValues('type', Object.values(PendingActionType)))
@Check('CHK_pending_actions_status', inValues('status', Object.values(PendingActionStatus)))
@Check('CHK_pending_actions_responsible_kind', inValues('responsible_kind', Object.values(ResponsibleKind)))
@Check('CHK_pending_actions_cycle', `"cycle" >= 1`)
@Check(
	'CHK_pending_actions_resolved_at',
	`("status" = 'OPEN' AND "resolved_at" IS NULL) OR ("status" = 'RESOLVED' AND "resolved_at" IS NOT NULL)`,
)
export class PendingAction {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_pending_actions' })
	id: string = uuidv7();

	@Column({ name: 'pull_request_id', type: 'uuid' })
	pullRequestId: string;

	@ManyToOne(() => PullRequest, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'pull_request_id', foreignKeyConstraintName: 'FK_pending_actions_pull_request' })
	pullRequest: Relation<PullRequest>;

	@Column({ name: 'responsible_kind', type: 'varchar', length: 10 })
	responsibleKind: ResponsibleKind;

	@Column({ name: 'responsible_github_id', type: 'bigint' })
	responsibleGithubId: string;

	@Column({ name: 'responsible_user_id', type: 'uuid', nullable: true })
	responsibleUserId: string | null;

	@ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
	@JoinColumn({ name: 'responsible_user_id', foreignKeyConstraintName: 'FK_pending_actions_responsible_user' })
	responsibleUser: Relation<User> | null;

	@Column({ name: 'type', type: 'varchar', length: 30 })
	type: PendingActionType;

	@Column({ name: 'cycle', type: 'integer' })
	cycle: number;

	@Column({ name: 'pending_since', type: 'timestamptz' })
	pendingSince: Date;

	@Column({ name: 'status', type: 'varchar', length: 20, default: PendingActionStatus.OPEN })
	status: PendingActionStatus;

	@Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
	resolvedAt: Date | null;

	@Column({ name: 'dedup_key', type: 'varchar', length: 128 })
	dedupKey: string;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
