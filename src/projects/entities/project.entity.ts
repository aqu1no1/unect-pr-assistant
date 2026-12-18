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
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';
import { User } from '@/users/entities/user.entity.js';

@Entity({ name: 'projects' })
@Unique('UQ_projects_name', ['name'])
@Check('CHK_projects_status', inValues('status', Object.values(ProjectStatus)))
@Check('CHK_projects_required_approvals', '"required_approvals" BETWEEN 1 AND 10')
@Index('IDX_projects_merge_owner_user_id', ['mergeOwnerUserId'])
export class Project {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_projects' })
	id: string = uuidv7();

	@Column({ name: 'name', type: 'varchar', length: 120 })
	name: string;

	@Column({ name: 'status', type: 'varchar', length: 20, default: ProjectStatus.ACTIVE })
	status: ProjectStatus;

	@Column({ name: 'required_approvals', type: 'smallint', default: 1 })
	requiredApprovals: number;

	@Column({ name: 'merge_owner_user_id', type: 'uuid', nullable: true })
	mergeOwnerUserId: string | null;

	@ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
	@JoinColumn({ name: 'merge_owner_user_id', foreignKeyConstraintName: 'FK_projects_merge_owner' })
	mergeOwner: Relation<User> | null;

	@Column({ name: 'notify_team_reviews', type: 'boolean', default: false })
	notifyTeamReviews: boolean;

	@Column({ name: 'expose_pr_title', type: 'boolean', default: false })
	exposePrTitle: boolean;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
