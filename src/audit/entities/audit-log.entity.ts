import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { User } from '@/users/entities/user.entity.js';

@Entity({ name: 'audit_logs' })
@Index('IDX_audit_logs_actor_user_id', ['actorUserId'])
@Index('IDX_audit_logs_resource_type_resource_id', ['resourceType', 'resourceId'])
@Index('IDX_audit_logs_created_at', ['createdAt'])
export class AuditLog {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_audit_logs' })
	id: string = uuidv7();

	@Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
	actorUserId: string | null;

	@ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
	@JoinColumn({ name: 'actor_user_id', foreignKeyConstraintName: 'FK_audit_logs_actor_user' })
	actorUser: Relation<User> | null;

	@Column({ name: 'action', type: 'varchar', length: 100 })
	action: string;

	@Column({ name: 'resource_type', type: 'varchar', length: 50 })
	resourceType: string;

	@Column({ name: 'resource_id', type: 'varchar', length: 64, nullable: true })
	resourceId: string | null;

	@Column({ name: 'metadata', type: 'jsonb', default: {} })
	metadata: Record<string, unknown>;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;
}
