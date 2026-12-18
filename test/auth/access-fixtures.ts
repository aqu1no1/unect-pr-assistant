import type { DataSource } from 'typeorm';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { Notification } from '@/notifications/entities/notification.entity.js';
import { PendingAction } from '@/pending-actions/entities/pending-action.entity.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { Project } from '@/projects/entities/project.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { ProjectStatus } from '@/projects/enums/project-status.enum.js';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';

export interface ProjectFixture {
	project: Project;
	repository: Repository;
	pullRequests: PullRequest[];
	pendingAction: PendingAction;
}

export interface AccessFixture {
	a: ProjectFixture;
	b: ProjectFixture;
	c: ProjectFixture;
	archived: ProjectFixture;
	member: AuthenticatedUser;
	inactiveMember: AuthenticatedUser;
	manager: AuthenticatedUser;
	director: AuthenticatedUser;
}

let sequence = 0;

function next(): number {
	sequence += 1;
	return sequence;
}

export function toAuthenticated(user: User): AuthenticatedUser {
	return { id: user.id, role: user.role, status: user.status };
}

export function saveUser(dataSource: DataSource, role: UserRole, status = UserStatus.ACTIVE): Promise<User> {
	const users = dataSource.getRepository(User);
	return users.save(users.create({ name: `Pessoa ${next()}`, role, status }));
}

export function saveMembership(
	dataSource: DataSource,
	project: Project,
	user: User | AuthenticatedUser,
	status = ProjectMemberStatus.ACTIVE,
): Promise<ProjectMember> {
	const members = dataSource.getRepository(ProjectMember);
	return members.save(
		members.create({
			projectId: project.id,
			userId: user.id,
			status,
			startedAt: new Date(Date.now() - 60 * 60 * 1000),
			endedAt: status === ProjectMemberStatus.ENDED ? new Date() : null,
		}),
	);
}

export async function endMembership(dataSource: DataSource, membership: ProjectMember): Promise<void> {
	await dataSource
		.getRepository(ProjectMember)
		.update({ id: membership.id }, { status: ProjectMemberStatus.ENDED, endedAt: () => 'now()' });
}

export async function saveNotification(
	dataSource: DataSource,
	pendingAction: PendingAction,
	recipient: User | AuthenticatedUser,
): Promise<Notification> {
	const notifications = dataSource.getRepository(Notification);
	return notifications.save(
		notifications.create({
			pendingActionId: pendingAction.id,
			recipientUserId: recipient.id,
			dedupKey: `aviso-${next()}`,
		}),
	);
}

async function saveProject(
	dataSource: DataSource,
	label: string,
	pullRequestCount: number,
	status = ProjectStatus.ACTIVE,
): Promise<ProjectFixture> {
	const project = await dataSource
		.getRepository(Project)
		.save(dataSource.getRepository(Project).create({ name: `Projeto ${label} ${next()}`, status }));
	const repository = await dataSource.getRepository(Repository).save(
		dataSource.getRepository(Repository).create({
			projectId: project.id,
			githubRepositoryId: String(next()),
			installationId: '1',
			fullName: `acme/${label.toLowerCase()}-${sequence}`,
		}),
	);
	const pullRequests: PullRequest[] = [];
	for (let index = 0; index < pullRequestCount; index++) {
		pullRequests.push(
			await dataSource.getRepository(PullRequest).save(
				dataSource.getRepository(PullRequest).create({
					repositoryId: repository.id,
					number: next(),
					title: `PR do projeto ${label}`,
					authorGithubUserId: '10',
					authorLogin: 'autor',
					state: PullRequestState.OPEN,
					headSha: 'a'.repeat(40),
					openedAt: new Date(),
					lastSyncedAt: new Date(),
				}),
			),
		);
	}
	const pendingAction = await dataSource.getRepository(PendingAction).save(
		dataSource.getRepository(PendingAction).create({
			pullRequestId: pullRequests[0].id,
			responsibleKind: ResponsibleKind.USER,
			responsibleGithubId: '20',
			type: PendingActionType.REVIEW,
			cycle: 1,
			pendingSince: new Date(),
			dedupKey: `pendencia-${next()}`,
		}),
	);
	return { project, repository, pullRequests, pendingAction };
}

export async function seedAccessFixture(dataSource: DataSource): Promise<AccessFixture> {
	const a = await saveProject(dataSource, 'A', 3);
	const b = await saveProject(dataSource, 'B', 4);
	const c = await saveProject(dataSource, 'C', 2);
	const archived = await saveProject(dataSource, 'Arquivado', 1, ProjectStatus.ARCHIVED);

	const member = await saveUser(dataSource, UserRole.MEMBER);
	await saveMembership(dataSource, a.project, member);
	await saveMembership(dataSource, c.project, member);
	await saveMembership(dataSource, b.project, member, ProjectMemberStatus.ENDED);
	await saveMembership(dataSource, archived.project, member);

	const inactiveMember = await saveUser(dataSource, UserRole.MEMBER, UserStatus.INACTIVE);
	await saveMembership(dataSource, a.project, inactiveMember);

	const manager = await saveUser(dataSource, UserRole.DEVELOPMENT_MANAGER);
	const director = await saveUser(dataSource, UserRole.PROJECT_DIRECTOR);

	return {
		a,
		b,
		c,
		archived,
		member: toAuthenticated(member),
		inactiveMember: toAuthenticated(inactiveMember),
		manager: toAuthenticated(manager),
		director: toAuthenticated(director),
	};
}
