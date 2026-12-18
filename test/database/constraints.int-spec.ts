import { QueryFailedError, type DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { Review } from '@/pull-requests/entities/review.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { ReviewState } from '@/pull-requests/enums/review-state.enum.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { WebhookEvent } from '@/webhooks/entities/webhook-event.entity.js';
import { createTestDataSource, resetSchema } from './test-database.js';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';

const ABOVE_MAX_SAFE_INTEGER = '9007199254740993';
const MAX_BIGINT = '9223372036854775807';

let dataSource: DataSource;
let sequence = 0;

function next(): number {
	sequence += 1;
	return sequence;
}

async function expectViolation(action: Promise<unknown>, code: string, constraint: string): Promise<void> {
	const error: unknown = await action.then(
		() => undefined,
		(reason: unknown) => reason,
	);

	expect(error).toBeInstanceOf(QueryFailedError);
	expect(error).toMatchObject({ code, constraint });
}

function saveUser(overrides: Partial<User> = {}): Promise<User> {
	const users = dataSource.getRepository(User);
	return users.save(users.create({ name: `Pessoa ${next()}`, role: UserRole.MEMBER, ...overrides }));
}

function saveProject(overrides: Partial<Project> = {}): Promise<Project> {
	const projects = dataSource.getRepository(Project);
	return projects.save(projects.create({ name: `Projeto ${next()}`, ...overrides }));
}

async function saveRepository(overrides: Partial<Repository> = {}): Promise<Repository> {
	const repositories = dataSource.getRepository(Repository);
	const projectId = overrides.projectId ?? (await saveProject()).id;
	return repositories.save(
		repositories.create({
			projectId,
			githubRepositoryId: String(next()),
			installationId: '1',
			fullName: `acme/repo-${sequence}`,
			...overrides,
		}),
	);
}

async function savePullRequest(overrides: Partial<PullRequest> = {}): Promise<PullRequest> {
	const pullRequests = dataSource.getRepository(PullRequest);
	const repositoryId = overrides.repositoryId ?? (await saveRepository()).id;
	return pullRequests.save(
		pullRequests.create({
			repositoryId,
			number: next(),
			title: 'Ajusta a validação',
			authorGithubUserId: '10',
			authorLogin: 'autor',
			state: PullRequestState.OPEN,
			headSha: 'a'.repeat(40),
			openedAt: new Date(),
			lastSyncedAt: new Date(),
			...overrides,
		}),
	);
}

async function savePendingAction(overrides: Partial<PendingAction> = {}): Promise<PendingAction> {
	const pendingActions = dataSource.getRepository(PendingAction);
	const pullRequestId = overrides.pullRequestId ?? (await savePullRequest()).id;
	return pendingActions.save(
		pendingActions.create({
			pullRequestId,
			responsibleKind: ResponsibleKind.USER,
			responsibleGithubId: '20',
			type: PendingActionType.REVIEW,
			cycle: 1,
			pendingSince: new Date(),
			dedupKey: `pendencia-${next()}`,
			...overrides,
		}),
	);
}

async function saveNotification(overrides: Partial<Notification> = {}): Promise<Notification> {
	const notifications = dataSource.getRepository(Notification);
	const pendingActionId = overrides.pendingActionId ?? (await savePendingAction()).id;
	const recipientUserId = overrides.recipientUserId ?? (await saveUser()).id;
	return notifications.save(
		notifications.create({ pendingActionId, recipientUserId, dedupKey: `aviso-${next()}`, ...overrides }),
	);
}

function saveReview(pullRequestId: string, reviewerGithubUserId: string, cycle: number): Promise<Review> {
	const reviews = dataSource.getRepository(Review);
	return reviews.save(
		reviews.create({
			pullRequestId,
			reviewerGithubUserId,
			reviewerLogin: 'revisor',
			cycle,
			state: ReviewState.APPROVED,
			commitId: 'b'.repeat(40),
			submittedAt: new Date(),
		}),
	);
}

function saveMember(projectId: string, userId: string, overrides: Partial<ProjectMember> = {}): Promise<ProjectMember> {
	const members = dataSource.getRepository(ProjectMember);
	return members.save(members.create({ projectId, userId, ...overrides }));
}

function saveWebhookEvent(deliveryId: string): Promise<WebhookEvent> {
	const events = dataSource.getRepository(WebhookEvent);
	return events.save(events.create({ deliveryId, event: 'pull_request', action: 'opened' }));
}

describe('Constraints do schema (PostgreSQL)', () => {
	beforeAll(async () => {
		dataSource = await createTestDataSource();
		await resetSchema(dataSource);
	});

	afterAll(async () => {
		await dataSource.destroy();
	});

	beforeEach(async () => {
		const tables = dataSource.entityMetadatas.map((metadata) => `"${metadata.tableName}"`).join(', ');
		await dataSource.query(`TRUNCATE ${tables} CASCADE`);
	});

	describe('unicidade', () => {
		it.each<[string, () => Promise<unknown>]>([
			[
				'UQ_users_github_user_id',
				async () => {
					await saveUser({ githubUserId: '100' });
					await saveUser({ githubUserId: '100' });
				},
			],
			[
				'UQ_users_telegram_user_id',
				async () => {
					await saveUser({ telegramUserId: '200' });
					await saveUser({ telegramUserId: '200' });
				},
			],
			[
				'UQ_projects_name',
				async () => {
					await saveProject({ name: 'Portal' });
					await saveProject({ name: 'Portal' });
				},
			],
			[
				'UQ_project_members_project_id_user_id_active',
				async () => {
					const [project, user] = await Promise.all([saveProject(), saveUser()]);
					await saveMember(project.id, user.id);
					await saveMember(project.id, user.id);
				},
			],
			[
				'UQ_repositories_github_repository_id',
				async () => {
					await saveRepository({ githubRepositoryId: '300' });
					await saveRepository({ githubRepositoryId: '300' });
				},
			],
			[
				'UQ_pull_requests_repository_id_number',
				async () => {
					const repository = await saveRepository();
					await savePullRequest({ repositoryId: repository.id, number: 7 });
					await savePullRequest({ repositoryId: repository.id, number: 7 });
				},
			],
			[
				'UQ_reviews_pull_request_id_reviewer_github_user_id_cycle',
				async () => {
					const pullRequest = await savePullRequest();
					await saveReview(pullRequest.id, '400', 1);
					await saveReview(pullRequest.id, '400', 1);
				},
			],
			[
				'UQ_pending_actions_dedup_key',
				async () => {
					await savePendingAction({ dedupKey: 'pr-1:review:1' });
					await savePendingAction({ dedupKey: 'pr-1:review:1' });
				},
			],
			[
				'UQ_notifications_dedup_key',
				async () => {
					await saveNotification({ dedupKey: 'aviso-1' });
					await saveNotification({ dedupKey: 'aviso-1' });
				},
			],
			[
				'UQ_webhook_events_delivery_id',
				async () => {
					await saveWebhookEvent('72d3162e-cc78-11e3-81ab-4c9367dc0958');
					await saveWebhookEvent('72d3162e-cc78-11e3-81ab-4c9367dc0958');
				},
			],
		])('recusa duplicata em %s', async (constraint, insertDuplicate) => {
			await expectViolation(insertDuplicate(), UNIQUE_VIOLATION, constraint);
		});

		it('aceita várias linhas sem IDs externos', async () => {
			await saveUser();
			await saveUser();

			expect(await dataSource.getRepository(User).count()).toBe(2);
		});

		it('aceita um novo vínculo ativo depois que o anterior foi encerrado', async () => {
			const [project, user] = await Promise.all([saveProject(), saveUser()]);
			await saveMember(project.id, user.id, {
				status: ProjectMemberStatus.ENDED,
				startedAt: new Date('2026-01-01T00:00:00Z'),
				endedAt: new Date('2026-06-01T00:00:00Z'),
			});

			await expect(saveMember(project.id, user.id)).resolves.toBeInstanceOf(ProjectMember);
		});

		it('aceita o mesmo revisor em outro ciclo', async () => {
			const pullRequest = await savePullRequest();
			await saveReview(pullRequest.id, '400', 1);

			await expect(saveReview(pullRequest.id, '400', 2)).resolves.toBeInstanceOf(Review);
		});
	});

	describe('IDs do GitHub e do Telegram', () => {
		it.each([ABOVE_MAX_SAFE_INTEGER, MAX_BIGINT])('grava e lê %s sem perda de precisão', async (id) => {
			const saved = await saveUser({ githubUserId: id, telegramUserId: id });

			const found = await dataSource.getRepository(User).findOneByOrFail({ id: saved.id });

			expect(found.githubUserId).toBe(id);
			expect(found.telegramUserId).toBe(id);
		});

		it('encontra o usuário pelo ID do GitHub acima de 2^53', async () => {
			const saved = await saveUser({ githubUserId: ABOVE_MAX_SAFE_INTEGER });

			const found = await dataSource.getRepository(User).findOneBy({ githubUserId: ABOVE_MAX_SAFE_INTEGER });

			expect(found?.id).toBe(saved.id);
		});
	});

	describe('configuração por projeto e repositório', () => {
		it('cria projeto e repositório com os defaults conservadores', async () => {
			const repository = await saveRepository();

			const project = await dataSource.getRepository(Project).findOneByOrFail({ id: repository.projectId });
			const found = await dataSource.getRepository(Repository).findOneByOrFail({ id: repository.id });

			expect(project).toMatchObject({
				requiredApprovals: 1,
				mergeOwnerUserId: null,
				notifyTeamReviews: false,
				exposePrTitle: false,
			});
			expect(found.requiredChecks).toEqual([]);
		});

		it('grava e lê a lista de checks obrigatórios', async () => {
			const repository = await saveRepository({ requiredChecks: ['ci / build', 'ci / test'] });

			const found = await dataSource.getRepository(Repository).findOneByOrFail({ id: repository.id });

			expect(found.requiredChecks).toEqual(['ci / build', 'ci / test']);
		});
	});

	describe('checks', () => {
		it('recusa papel fora da lista', async () => {
			await expectViolation(
				dataSource.query(`INSERT INTO users (id, name, role) VALUES ($1, $2, $3)`, [
					uuidv7(),
					'Pessoa',
					'ADMIN',
				]),
				CHECK_VIOLATION,
				'CHK_users_role',
			);
		});

		it('recusa pendência resolvida sem data de resolução', async () => {
			await expectViolation(
				savePendingAction({ status: PendingActionStatus.RESOLVED }),
				CHECK_VIOLATION,
				'CHK_pending_actions_resolved_at',
			);
		});

		it.each([0, 11])('recusa %s aprovações mínimas no projeto', async (requiredApprovals) => {
			await expectViolation(
				saveProject({ requiredApprovals }),
				CHECK_VIOLATION,
				'CHK_projects_required_approvals',
			);
		});

		it('recusa mais de 50 checks obrigatórios no repositório', async () => {
			const requiredChecks = Array.from({ length: 51 }, (_, index) => `check-${index}`);

			await expectViolation(
				saveRepository({ requiredChecks }),
				CHECK_VIOLATION,
				'CHK_repositories_required_checks',
			);
		});

		it('recusa vínculo encerrado sem data de fim', async () => {
			const [project, user] = await Promise.all([saveProject(), saveUser()]);

			await expectViolation(
				saveMember(project.id, user.id, { status: ProjectMemberStatus.ENDED }),
				CHECK_VIOLATION,
				'CHK_project_members_ended_at',
			);
		});
	});

	describe('chaves estrangeiras', () => {
		it('impede apagar projeto que ainda tem repositório', async () => {
			const repository = await saveRepository();

			await expectViolation(
				dataSource.getRepository(Project).delete(repository.projectId),
				FOREIGN_KEY_VIOLATION,
				'FK_repositories_project',
			);
		});

		it('apaga PRs, reviews e pendências junto com o repositório', async () => {
			const pullRequest = await savePullRequest();
			await saveReview(pullRequest.id, '400', 1);
			await savePendingAction({ pullRequestId: pullRequest.id });

			await dataSource.getRepository(Repository).delete(pullRequest.repositoryId);

			expect(await dataSource.getRepository(PullRequest).count()).toBe(0);
			expect(await dataSource.getRepository(Review).count()).toBe(0);
			expect(await dataSource.getRepository(PendingAction).count()).toBe(0);
		});

		it('volta o merge para o autor do PR quando o responsável fixo é apagado', async () => {
			const owner = await saveUser();
			const project = await saveProject({ mergeOwnerUserId: owner.id });

			await dataSource.getRepository(User).delete(owner.id);

			const found = await dataSource.getRepository(Project).findOneByOrFail({ id: project.id });
			expect(found.mergeOwnerUserId).toBeNull();
		});

		it('mantém o registro de auditoria quando o autor é apagado', async () => {
			const user = await saveUser();
			const audit = dataSource.getRepository(AuditLog);
			const log = await audit.save(
				audit.create({ actorUserId: user.id, action: 'user.created', resourceType: 'user' }),
			);

			await dataSource.getRepository(User).delete(user.id);

			const found = await audit.findOneByOrFail({ id: log.id });
			expect(found.actorUserId).toBeNull();
			expect(found.metadata).toEqual({});
		});
	});
});
