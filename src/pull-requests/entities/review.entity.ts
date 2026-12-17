import {
	Check,
	Column,
	CreateDateColumn,
	Entity,
	JoinColumn,
	ManyToOne,
	PrimaryColumn,
	Unique,
	UpdateDateColumn,
	type Relation,
} from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inValues } from '@/database/check-expression.js';
import { ReviewState } from '@/pull-requests/enums/review-state.enum.js';
import { PullRequest } from './pull-request.entity.js';

@Entity({ name: 'reviews' })
@Unique('UQ_reviews_pull_request_id_reviewer_github_user_id_cycle', ['pullRequestId', 'reviewerGithubUserId', 'cycle'])
@Check('CHK_reviews_state', inValues('state', Object.values(ReviewState)))
@Check('CHK_reviews_cycle', `"cycle" >= 1`)
export class Review {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_reviews' })
	id: string = uuidv7();

	@Column({ name: 'pull_request_id', type: 'uuid' })
	pullRequestId: string;

	@ManyToOne(() => PullRequest, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'pull_request_id', foreignKeyConstraintName: 'FK_reviews_pull_request' })
	pullRequest: Relation<PullRequest>;

	@Column({ name: 'reviewer_github_user_id', type: 'bigint' })
	reviewerGithubUserId: string;

	@Column({ name: 'reviewer_login', type: 'varchar', length: 39 })
	reviewerLogin: string;

	@Column({ name: 'cycle', type: 'integer' })
	cycle: number;

	@Column({ name: 'state', type: 'varchar', length: 20 })
	state: ReviewState;

	@Column({ name: 'commit_id', type: 'varchar', length: 64 })
	commitId: string;

	@Column({ name: 'submitted_at', type: 'timestamptz' })
	submittedAt: Date;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
