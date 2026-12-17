import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, Unique, UpdateDateColumn } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inValues } from '@/database/check-expression.js';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';

@Entity({ name: 'projects' })
@Unique('UQ_projects_name', ['name'])
@Check('CHK_projects_status', inValues('status', Object.values(ProjectStatus)))
export class Project {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_projects' })
	id: string = uuidv7();

	@Column({ name: 'name', type: 'varchar', length: 120 })
	name: string;

	@Column({ name: 'status', type: 'varchar', length: 20, default: ProjectStatus.ACTIVE })
	status: ProjectStatus;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
