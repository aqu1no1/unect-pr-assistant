import request from 'supertest';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { AuditAction } from '@/audit/enums/audit-action.enum.js';
import { ProjectMember } from '@/projects/entities/project-member.entity.js';
import { ProjectMemberStatus } from '@/projects/enums/project-member-status.enum.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { saveUser } from '@test/auth/access-fixtures.js';
import { asTelegramUser, startApp, type AppUnderTest } from '@test/app-under-test.js';

const DIRECTOR_TELEGRAM = '2001';
const MEMBER_TELEGRAM = '2002';

let subject: AppUnderTest;
let directorId: string;

function call(method: 'get' | 'post' | 'patch' | 'delete', path: string, telegramUserId = DIRECTOR_TELEGRAM) {
	return request(subject.app.getHttpServer())[method](`/api/admin${path}`).set(asTelegramUser(telegramUserId));
}

function auditOf(action: AuditAction, resourceId: string): Promise<AuditLog | null> {
	return subject.dataSource.getRepository(AuditLog).findOneBy({ action, resourceId });
}

beforeAll(async () => {
	subject = await startApp();
	const director = await saveUser(subject.dataSource, UserRole.PROJECT_DIRECTOR);
	const member = await saveUser(subject.dataSource, UserRole.MEMBER);
	directorId = director.id;
	await subject.dataSource.getRepository(User).update({ id: director.id }, { telegramUserId: DIRECTOR_TELEGRAM });
	await subject.dataSource.getRepository(User).update({ id: member.id }, { telegramUserId: MEMBER_TELEGRAM });
});

afterAll(async () => {
	await subject.close();
});

it('é só da gestão', async () => {
	await call('get', '/users', MEMBER_TELEGRAM).expect(403);
	await call('post', '/projects', MEMBER_TELEGRAM).send({ name: 'Projeto' }).expect(403);
});

it('cria e altera usuário, com auditoria de quem fez', async () => {
	const created = await call('post', '/users')
		.send({ name: 'Ana', role: UserRole.MEMBER, githubUserId: '501', githubLogin: 'ana' })
		.expect(201);

	expect(created.body).toMatchObject({ name: 'Ana', role: UserRole.MEMBER, telegramLinked: false });
	expect(await auditOf(AuditAction.USER_CREATED, created.body.id)).toMatchObject({ actorUserId: directorId });

	const updated = await call('patch', `/users/${created.body.id}`)
		.send({ role: UserRole.DEVELOPMENT_MANAGER })
		.expect(200);

	expect(updated.body.role).toBe(UserRole.DEVELOPMENT_MANAGER);
	expect(await auditOf(AuditAction.USER_UPDATED, created.body.id)).toMatchObject({
		metadata: { fields: ['role'], role: UserRole.DEVELOPMENT_MANAGER },
	});
});

it('ninguém altera o próprio papel nem o próprio status', async () => {
	await call('patch', `/users/${directorId}`).send({ role: UserRole.MEMBER }).expect(403);
	await call('patch', `/users/${directorId}`).send({ status: 'INACTIVE' }).expect(403);
	await call('patch', `/users/${directorId}`).send({ name: 'Novo nome' }).expect(200);
});

it('recusa GitHub duplicado com 409 e campo desconhecido com 400', async () => {
	await call('post', '/users').send({ name: 'Outra', role: UserRole.MEMBER, githubUserId: '501' }).expect(409);
	await call('post', '/users').send({ name: 'Outra', role: UserRole.MEMBER, telegramUserId: '77' }).expect(400);
});

it('cria projeto, repositório e vínculo, e encerra o vínculo', async () => {
	const project = await call('post', '/projects').send({ name: 'Projeto Admin', requiredApprovals: 2 }).expect(201);
	const repository = await call('post', `/projects/${project.body.id}/repositories`)
		.send({ githubRepositoryId: '9001', installationId: '1', fullName: 'acme/admin', requiredChecks: ['build'] })
		.expect(201);
	const user = await call('post', '/users').send({ name: 'Bia', role: UserRole.MEMBER }).expect(201);
	const member = await call('post', `/projects/${project.body.id}/members`)
		.send({ userId: user.body.id })
		.expect(201);

	expect(repository.body).toMatchObject({ projectId: project.body.id, requiredChecks: ['build'] });
	expect(await auditOf(AuditAction.REPOSITORY_CREATED, repository.body.id)).not.toBeNull();
	await call('post', `/projects/${project.body.id}/members`).send({ userId: user.body.id }).expect(409);

	const members = await call('get', `/projects/${project.body.id}/members`).expect(200);
	expect(members.body.data.map(({ userId }: { userId: string }) => userId)).toEqual([user.body.id]);

	await call('delete', `/projects/${project.body.id}/members/${user.body.id}`).expect(204);

	expect(await subject.dataSource.getRepository(ProjectMember).findOneBy({ id: member.body.id })).toMatchObject({
		status: ProjectMemberStatus.ENDED,
		endedAt: expect.any(Date),
	});
	expect(await auditOf(AuditAction.MEMBERSHIP_ENDED, member.body.id)).not.toBeNull();
	await call('delete', `/projects/${project.body.id}/members/${user.body.id}`).expect(404);
});

it('arquiva projeto e remove repositório', async () => {
	const project = await call('post', '/projects').send({ name: 'Projeto Arquivar' }).expect(201);
	const repository = await call('post', `/projects/${project.body.id}/repositories`)
		.send({ githubRepositoryId: '9002', installationId: '1', fullName: 'acme/arquivar' })
		.expect(201);

	await call('patch', `/projects/${project.body.id}`).send({ status: 'ARCHIVED' }).expect(200);
	await call('patch', `/repositories/${repository.body.id}`)
		.send({ requiredChecks: ['lint'] })
		.expect(200);
	await call('delete', `/repositories/${repository.body.id}`).expect(204);

	expect(await auditOf(AuditAction.REPOSITORY_DELETED, repository.body.id)).toMatchObject({
		metadata: { fullName: 'acme/arquivar' },
	});
	await call('delete', `/repositories/${repository.body.id}`).expect(404);
});

it('valida entrada e responde 404 para o que não existe', async () => {
	await call('post', '/projects').send({ name: '', requiredApprovals: 11 }).expect(400);
	await call('post', '/projects/00000000-0000-7000-8000-000000000000/repositories')
		.send({ githubRepositoryId: '9003', installationId: '1', fullName: 'acme/x' })
		.expect(404);
	await call('post', '/projects/00000000-0000-7000-8000-000000000000/repositories')
		.send({ githubRepositoryId: '9003', installationId: '1', fullName: '../etc' })
		.expect(400);
});

it('recusa null em campo obrigatório com 400', async () => {
	const user = await call('post', '/users').send({ name: 'Cora', role: UserRole.MEMBER }).expect(201);
	const project = await call('post', '/projects').send({ name: 'Projeto Null' }).expect(201);
	const repository = await call('post', `/projects/${project.body.id}/repositories`)
		.send({ githubRepositoryId: '9010', installationId: '1', fullName: 'acme/null' })
		.expect(201);

	await call('patch', `/users/${user.body.id}`).send({ role: null }).expect(400);
	await call('patch', `/users/${user.body.id}`).send({ name: null }).expect(400);
	await call('post', '/projects').send({ name: 'Outro', requiredApprovals: null }).expect(400);
	await call('patch', `/projects/${project.body.id}`).send({ exposePrTitle: null }).expect(400);
	await call('patch', `/repositories/${repository.body.id}`).send({ requiredChecks: null }).expect(400);
	await call('patch', `/users/${user.body.id}`).send({ githubLogin: null }).expect(200);
	await call('patch', `/projects/${project.body.id}`).send({ mergeOwnerUserId: null }).expect(200);
});
