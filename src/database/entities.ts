import { AccountLinkRequest } from '@/account-links/entities/account-link-request.entity.js';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { Review } from '@/pull-requests/entities/review.entity.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';

export const ENTITIES = [
	User,
	Project,
	ProjectMember,
	Repository,
	PullRequest,
	Review,
	PendingAction,
	Notification,
	WebhookEvent,
	AuditLog,
	AccountLinkRequest,
];
