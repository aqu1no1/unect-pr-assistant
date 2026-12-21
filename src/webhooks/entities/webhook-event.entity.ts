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
import { WebhookEventStatus } from '@/webhooks/enums/webhook-event-status.enum.js';

@Entity({ name: 'webhook_events' })
@Unique('UQ_webhook_events_delivery_id', ['deliveryId'])
@Index('IDX_webhook_events_created_at', ['createdAt'])
@Check('CHK_webhook_events_status', inValues('status', Object.values(WebhookEventStatus)))
export class WebhookEvent {
	@PrimaryColumn({ name: 'id', type: 'uuid', primaryKeyConstraintName: 'PK_webhook_events' })
	id: string = uuidv7();

	@Column({ name: 'delivery_id', type: 'varchar', length: 64 })
	deliveryId: string;

	@Column({ name: 'event', type: 'varchar', length: 50 })
	event: string;

	@Column({ name: 'action', type: 'varchar', length: 50, nullable: true })
	action: string | null;

	@Column({ name: 'repository_id', type: 'uuid', nullable: true })
	repositoryId: string | null;

	@ManyToOne(() => Repository, { onDelete: 'SET NULL', nullable: true })
	@JoinColumn({ name: 'repository_id', foreignKeyConstraintName: 'FK_webhook_events_repository' })
	repository: Relation<Repository> | null;

	@Column({ name: 'pull_request_number', type: 'integer', nullable: true })
	pullRequestNumber: number | null;

	@Column({ name: 'head_sha', type: 'varchar', length: 64, nullable: true })
	headSha: string | null;

	@Column({ name: 'status', type: 'varchar', length: 20, default: WebhookEventStatus.RECEIVED })
	status: WebhookEventStatus;

	@Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
	processedAt: Date | null;

	@CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
	createdAt: Date;

	@UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
	updatedAt: Date;
}
