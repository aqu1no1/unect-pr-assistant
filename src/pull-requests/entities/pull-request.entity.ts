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
import { Repository } from '@/repositories/entities/repository.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';

@Entity({ name: 'pull_requests' })
@Unique('UQ_pull_requests_repository_id_number', ['repositoryId', 'number'])
@Index('IDX_pull_requests_state', ['state'])
@Index('IDX_pull_requests_closed_at', ['closedAt'])
@Check('CHK_pull_requests_state', inValues('state', Object.values(PullRequestState)))
@Check('CHK_pull_requests_number', `"number" > 0`)
export class PullRequest {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_pull_requests' })
	id: string = uuidv7();

	@Column({ name: 'repository_id', type: 'uuid' })
	repositoryId: string;

	@ManyToOne(() => Repository, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'repository_id', foreignKeyConstraintName: 'FK_pull_requests_repository' })
	repository: Relation<Repository>;

	@Column({ name: 'number', type: 'integer' })
	number: number;

	@Column({ name: 'title', type: 'varchar', length: 256 })
	title: string;

	@Column({ name: 'author_github_user_id', type: 'bigint' })
	authorGithubUserId: string;

	@Column({ name: 'author_login', type: 'varchar', length: 39 })
	authorLogin: string;

	@Column({ name: 'state', type: 'varchar', length: 20 })
	state: PullRequestState;

	@Column({ name: 'draft', type: 'boolean', default: false })
	draft: boolean;

	@Column({ name: 'head_sha', type: 'varchar', length: 64 })
	headSha: string;

	@Column({ name: 'mergeable', type: 'boolean', nullable: true })
	mergeable: boolean | null;

	@Column({ name: 'opened_at', type: 'timestamptz' })
	openedAt: Date;

	@Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
	closedAt: Date | null;

	@Column({ name: 'merged_at', type: 'timestamptz', nullable: true })
	mergedAt: Date | null;

	@Column({ name: 'github_updated_at', type: 'timestamptz', nullable: true })
	githubUpdatedAt: Date | null;

	@Column({ name: 'last_synced_at', type: 'timestamptz' })
	lastSyncedAt: Date;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
