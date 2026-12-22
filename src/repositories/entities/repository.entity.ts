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
import { Project } from '@/projects/entities/project.entity.js';

@Entity({ name: 'repositories' })
@Unique('UQ_repositories_github_repository_id', ['githubRepositoryId'])
@Check('CHK_repositories_required_checks', 'cardinality("required_checks") <= 50')
@Index('IDX_repositories_project_id', ['projectId'])
@Index('IDX_repositories_full_name', ['fullName'])
export class Repository {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_repositories' })
	id: string = uuidv7();

	@Column({ name: 'project_id', type: 'uuid' })
	projectId: string;

	@ManyToOne(() => Project, { onDelete: 'RESTRICT' })
	@JoinColumn({ name: 'project_id', foreignKeyConstraintName: 'FK_repositories_project' })
	project: Relation<Project>;

	@Column({ name: 'github_repository_id', type: 'bigint' })
	githubRepositoryId: string;

	@Column({ name: 'installation_id', type: 'bigint' })
	installationId: string;

	@Column({ name: 'full_name', type: 'varchar', length: 140 })
	fullName: string;

	@Column({ name: 'required_checks', type: 'varchar', length: 255, array: true, default: () => "'{}'" })
	requiredChecks: string[];

	@Column({ name: 'last_synced_at', type: 'timestamptz', nullable: true })
	lastSyncedAt: Date | null;

	@Column({ name: 'stale_since', type: 'timestamptz', nullable: true })
	staleSince: Date | null;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
