import {
	Check,
	Column,
	CreateDateColumn,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	PrimaryColumn,
	UpdateDateColumn,
	type Relation,
} from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inValues } from '@/database/check-expression.js';
import { User } from '@/users/entities/user.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { Project } from './project.entity.js';

@Entity({ name: 'project_members' })
@Index('UQ_project_members_project_id_user_id_active', ['projectId', 'userId'], {
	unique: true,
	where: `"status" = 'ACTIVE'`,
})
@Index('IDX_project_members_user_id', ['userId'])
@Check('CHK_project_members_status', inValues('status', Object.values(ProjectMemberStatus)))
@Check(
	'CHK_project_members_ended_at',
	`("status" = 'ACTIVE' AND "ended_at" IS NULL) OR ("status" = 'ENDED' AND "ended_at" IS NOT NULL AND "ended_at" >= "started_at")`,
)
export class ProjectMember {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_project_members' })
	id: string = uuidv7();

	@Column({ name: 'project_id', type: 'uuid' })
	projectId: string;

	@ManyToOne(() => Project, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'project_id', foreignKeyConstraintName: 'FK_project_members_project' })
	project: Relation<Project>;

	@Column({ name: 'user_id', type: 'uuid' })
	userId: string;

	@ManyToOne(() => User, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_project_members_user' })
	user: Relation<User>;

	@Column({ name: 'status', type: 'varchar', length: 20, default: ProjectMemberStatus.ACTIVE })
	status: ProjectMemberStatus;

	@Column({ name: 'started_at', type: 'timestamptz', default: () => 'now()' })
	startedAt: Date;

	@Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
	endedAt: Date | null;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
