import {
	Controller,
	Get,
	Global,
	Module,
	Param,
	ParseUUIDPipe,
	Query,
	type DynamicModule,
	type INestApplication,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { AccessPolicy } from '@/auth/access-policy.service.js';
import { AuthModule } from '@/auth/auth.module.js';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { CurrentUser } from '@/auth/decorators/current-user.decorator.js';
import { ProjectAccess } from '@/auth/decorators/project-access.decorator.js';
import { Public } from '@/auth/decorators/public.decorator.js';
import { Roles } from '@/auth/decorators/roles.decorator.js';
import { ALL_ROLES, GLOBAL_ROLES } from '@/auth/global-roles.js';
import { ProjectResource } from '@/auth/project-resource.enum.js';
import { validateEnv } from '@/config/env.validation.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { createTestDataSource, resetSchema } from '@test/database/test-database.js';
import { endMembership, saveMembership, saveUser, seedAccessFixture, type AccessFixture } from './access-fixtures.js';

const TEST_USER_HEADER = 'x-test-user-id';

@Controller('probe')
class ProbeController {
	constructor(private readonly policy: AccessPolicy) {}

	@Public()
	@Get('public')
	open(): { ok: true } {
		return { ok: true };
	}

	@Get('undeclared')
	undeclared(): { ok: true } {
		return { ok: true };
	}

	@Roles(GLOBAL_ROLES)
	@Get('management')
	management(): { ok: true } {
		return { ok: true };
	}

	@Roles(ALL_ROLES)
	@Get('projects')
	async projects(
		@CurrentUser() user: AuthenticatedUser,
		@Query('page') page = '1',
	): Promise<{ data: string[]; total: number }> {
		const [rows, total] = await this.policy
			.visibleProjects(user)
			.orderBy('project.id', 'ASC')
			.take(1)
			.skip(Number(page) - 1)
			.getManyAndCount();
		return { data: rows.map((row) => row.id), total };
	}

	@Roles(ALL_ROLES)
	@ProjectAccess({ resource: ProjectResource.PROJECT, param: 'id' })
	@Get('projects/:id')
	project(@Param('id', ParseUUIDPipe) id: string): { id: string } {
		return { id };
	}

	@Roles(ALL_ROLES)
	@ProjectAccess({ resource: ProjectResource.PULL_REQUEST, param: 'id' })
	@Get('pull-requests/:id')
	pullRequest(@Param('id', ParseUUIDPipe) id: string): { id: string } {
		return { id };
	}
}

@Global()
@Module({})
class TestDatabaseModule {
	static register(source: DataSource): DynamicModule {
		return {
			module: TestDatabaseModule,
			providers: [{ provide: DataSource, useValue: source }],
			exports: [DataSource],
		};
	}
}

interface ProjectPage {
	data: string[];
	total: number;
}

let dataSource: DataSource;
let app: INestApplication;
let fixture: AccessFixture;

function as(user: AuthenticatedUser | undefined, path: string): request.Test {
	const call = request(app.getHttpServer()).get(path);
	return user === undefined ? call : call.set(TEST_USER_HEADER, user.id);
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	fixture = await seedAccessFixture(dataSource);

	const moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			TestDatabaseModule.register(dataSource),
			AuthModule,
		],
		controllers: [ProbeController],
	}).compile();
	app = moduleRef.createNestApplication({ logger: false });
	app.use(async (req: Request, _res: Response, next: NextFunction) => {
		const id = req.header(TEST_USER_HEADER);
		if (id !== undefined) {
			const user = await dataSource.getRepository(User).findOneByOrFail({ id });
			Object.assign(req, { user: { id: user.id, role: user.role, status: user.status } });
		}
		next();
	});
	await app.init();
});

afterAll(async () => {
	await app.close();
	await dataSource.destroy();
});

describe('Autorização por HTTP', () => {
	it('rota pública responde sem usuário', async () => {
		await as(undefined, '/probe/public').expect(200);
	});

	it.each(Object.values(UserRole))('rota sem regra declarada é negada para %s', async (role) => {
		const user =
			role === UserRole.MEMBER
				? fixture.member
				: role === UserRole.DEVELOPMENT_MANAGER
					? fixture.manager
					: fixture.director;

		await as(user, '/probe/undeclared').expect(403);
	});

	it('rota sem regra declarada é negada sem usuário', async () => {
		await as(undefined, '/probe/undeclared').expect(403);
	});

	it('rota com papel exige usuário autenticado', async () => {
		await as(undefined, '/probe/projects').expect(401);
	});

	it('assessor não entra na rota de gestão; gerente e diretor entram', async () => {
		await as(fixture.member, '/probe/management').expect(403);
		await as(fixture.manager, '/probe/management').expect(200);
		await as(fixture.director, '/probe/management').expect(200);
	});

	it('usuário inativo é negado em qualquer rota com papel', async () => {
		await as(fixture.inactiveMember, '/probe/projects').expect(403);
		await as(fixture.inactiveMember, `/probe/projects/${fixture.a.project.id}`).expect(403);
		await as(fixture.inactiveMember, '/probe/management').expect(403);
	});

	it('assessor de A e C pagina só os próprios projetos, com total filtrado', async () => {
		const pages: ProjectPage[] = await Promise.all(
			['1', '2', '3'].map(
				async (page) => (await as(fixture.member, `/probe/projects?page=${page}`).expect(200)).body,
			),
		);

		expect(pages.map((page) => page.total)).toEqual([2, 2, 2]);
		expect(pages.flatMap((page) => page.data).toSorted()).toEqual(
			[fixture.a.project.id, fixture.c.project.id].toSorted(),
		);
	});

	it('gerente pagina todos os projetos ativos', async () => {
		const response = await as(fixture.manager, '/probe/projects').expect(200);

		expect(response.body.total).toBe(3);
	});

	it('projeto e PR de B respondem igual a inexistente para o assessor', async () => {
		const forbiddenProject = await as(fixture.member, `/probe/projects/${fixture.b.project.id}`).expect(404);
		const missingProject = await as(fixture.member, `/probe/projects/${uuidv7()}`).expect(404);
		const malformedProject = await as(fixture.member, '/probe/projects/nao-e-uuid').expect(404);
		const forbiddenPr = await as(fixture.member, `/probe/pull-requests/${fixture.b.pullRequests[0].id}`).expect(
			404,
		);
		const missingPr = await as(fixture.member, `/probe/pull-requests/${uuidv7()}`).expect(404);

		expect(forbiddenProject.body).toEqual(missingProject.body);
		expect(malformedProject.body).toEqual(missingProject.body);
		expect(forbiddenPr.body).toEqual(missingPr.body);
	});

	it('assessor acessa projeto e PR com vínculo ativo', async () => {
		await as(fixture.member, `/probe/projects/${fixture.a.project.id}`).expect(200);
		await as(fixture.member, `/probe/pull-requests/${fixture.c.pullRequests[0].id}`).expect(200);
	});

	it('gerente e diretor acessam projeto e PR de B sem vínculo', async () => {
		for (const user of [fixture.manager, fixture.director]) {
			await as(user, `/probe/projects/${fixture.b.project.id}`).expect(200);
			await as(user, `/probe/pull-requests/${fixture.b.pullRequests[0].id}`).expect(200);
		}
	});

	it('encerrar o vínculo revoga a consulta na requisição seguinte', async () => {
		const user = await saveUser(dataSource, UserRole.MEMBER);
		const membership = await saveMembership(dataSource, fixture.b.project, user);
		const caller = { id: user.id, role: user.role, status: user.status };

		await as(caller, `/probe/pull-requests/${fixture.b.pullRequests[0].id}`).expect(200);
		await endMembership(dataSource, membership);
		await as(caller, `/probe/pull-requests/${fixture.b.pullRequests[0].id}`).expect(404);
		expect((await as(caller, '/probe/projects').expect(200)).body.total).toBe(0);
	});
});
