import { ConfigModule } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { ACCOUNT_LINK_RATE_LIMIT } from '@/rate-limit/rate-limits.js';
import { AccountLinksModule } from '@/account-links/account-links.module.js';
import { AccountLinkRequest } from '@/account-links/entities/account-link-request.entity.js';
import { AccountLinkRefusal } from '@/account-links/enums/account-link-refusal.enum.js';
import { createLinkToken } from '@/account-links/link-token.js';
import { configureApp } from '@/app.setup.js';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { AuditAction } from '@/audit/enums/audit-action.enum.js';
import { AuthModule } from '@/auth/auth.module.js';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from '@/database/data-source-options.js';
import { GITHUB_OAUTH_PORT, type GithubOauthPort } from '@/github/github-oauth.port.js';
import { GithubError, GithubErrorKind } from '@/github/github.error.js';
import { LoggerModule } from '@/logger/logger.module.js';
import { QueuesModule } from '@/queues/queues.module.js';
import { RateLimitModule } from '@/rate-limit/rate-limit.module.js';
import { User } from '@/users/entities/user.entity.js';
import { UserRole } from '@/users/enums/user-role.enum.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { createTestDataSource, loadTestEnv, resetSchema, testDatabaseEnv } from '@test/database/test-database.js';

const ROUTE = '/api/telegram-links';
const SERVICE_TOKEN = process.env.BOT_BACKEND_SERVICE_TOKEN ?? '';
const CODE = 'codigo-do-github';

const identify = vi.fn<GithubOauthPort['identify']>();

let dataSource: DataSource;
let app: NestExpressApplication;
let sequence = 0;
let clientIp = '';

function next(): string {
	sequence += 1;
	return String(sequence);
}

function saveUser(overrides: Partial<User> = {}): Promise<User> {
	const users = dataSource.getRepository(User);
	const id = next();
	return users.save(
		users.create({ name: `Pessoa ${id}`, role: UserRole.MEMBER, githubUserId: `1000${id}`, ...overrides }),
	);
}

function storedUser(id: string): Promise<User> {
	return dataSource.getRepository(User).findOneByOrFail({ id });
}

function startRequest(telegramUserId: unknown, token = SERVICE_TOKEN): request.Test {
	return request(app.getHttpServer()).post(ROUTE).set('authorization', `Bearer ${token}`).send({ telegramUserId });
}

async function startLink(telegramUserId: string): Promise<string> {
	const { body }: { body: { url: string } } = await startRequest(telegramUserId).expect(201);
	return new URL(body.url).searchParams.get('state') ?? '';
}

function openCallback(query: Record<string, string>): request.Test {
	return request(app.getHttpServer()).get(`${ROUTE}/callback`).set('x-forwarded-for', clientIp).query(query);
}

function confirm(token: string): request.Test {
	return request(app.getHttpServer())
		.post(`${ROUTE}/confirm`)
		.set('x-forwarded-for', clientIp)
		.type('form')
		.send({ token });
}

function unlink(telegramUserId: string): request.Test {
	return request(app.getHttpServer())
		.delete(`${ROUTE}/${telegramUserId}`)
		.set('authorization', `Bearer ${SERVICE_TOKEN}`);
}

function confirmationToken(html: string): string {
	return /name="token" value="([\w-]+)"/.exec(html)?.[1] ?? '';
}

async function authorize(user: User, telegramUserId: string): Promise<string> {
	identify.mockResolvedValue({ id: user.githubUserId ?? '', login: 'pessoa' });
	const response = await openCallback({ state: await startLink(telegramUserId), code: CODE }).expect(200);
	return confirmationToken(response.text);
}

async function auditTrail(): Promise<[string, unknown][]> {
	const logs = await dataSource.getRepository(AuditLog).find({ order: { createdAt: 'ASC', id: 'ASC' } });
	return logs.map(({ action, metadata }) => [action, metadata.reason]);
}

function refused(reason: AccountLinkRefusal): [string, unknown] {
	return [AuditAction.TELEGRAM_LINK_REFUSED, reason];
}

beforeAll(async () => {
	dataSource = await createTestDataSource();
	await resetSchema(dataSource);
	const moduleRef = await Test.createTestingModule({
		imports: [
			ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
			LoggerModule,
			TypeOrmModule.forRoot(createDataSourceOptions(testDatabaseEnv(loadTestEnv()))),
			AuthModule,
			QueuesModule.forRoot(),
			RateLimitModule,
			AccountLinksModule,
		],
	})
		.overrideProvider(GITHUB_OAUTH_PORT)
		.useValue({
			authorizationUrl: ({ state }) => `https://github.test/authorize?state=${state}`,
			identify,
		} satisfies GithubOauthPort)
		.compile();
	app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
	configureApp(app);
	await app.init();
});

beforeEach(async () => {
	identify.mockReset();
	clientIp = `203.0.113.${next()}`;
	await dataSource.query(`TRUNCATE "account_link_requests", "audit_logs", "users" CASCADE`);
});

afterAll(async () => {
	await app.close();
	await dataSource.destroy();
});

describe('Vinculação', () => {
	it('só grava o vínculo depois da confirmação', async () => {
		const user = await saveUser();
		const telegramUserId = next();

		const token = await authorize(user, telegramUserId);
		expect((await storedUser(user.id)).telegramUserId).toBeNull();

		await confirm(token).expect(200);
		expect((await storedUser(user.id)).telegramUserId).toBe(telegramUserId);
		expect(await auditTrail()).toEqual([[AuditAction.TELEGRAM_LINKED, undefined]]);
		expect(await dataSource.getRepository(AccountLinkRequest).count()).toBe(0);
	});

	it('não guarda o state, o code nem o token de confirmação', async () => {
		const user = await saveUser();
		identify.mockResolvedValue({ id: user.githubUserId ?? '', login: 'pessoa' });
		const state = await startLink(next());
		const token = confirmationToken((await openCallback({ state, code: CODE })).text);

		const stored = JSON.stringify([
			await dataSource.getRepository(AccountLinkRequest).find(),
			await dataSource.getRepository(AuditLog).find(),
			await dataSource.getRepository(User).find(),
		]);

		expect(token).not.toBe('');
		for (const secret of [state, CODE, token]) {
			expect(stored).not.toContain(secret);
		}
	});

	it('a página não fica em cache, em iframe nem vaza a URL', async () => {
		const { headers } = await openCallback({});

		expect(headers['cache-control']).toBe('no-store');
		expect(headers['referrer-policy']).toBe('no-referrer');
		expect(headers['x-frame-options']).toBe('DENY');
	});
});

describe('Link recusado', () => {
	it('recusa state ausente ou adulterado sem consultar o GitHub', async () => {
		await startLink(next());

		await openCallback({ code: CODE }).expect(400);
		await openCallback({ code: CODE, state: 'adulterado' }).expect(400);
		await openCallback({ code: CODE, state: createLinkToken() }).expect(400);

		expect(identify).not.toHaveBeenCalled();
		expect(await auditTrail()).toEqual(Array(3).fill(refused(AccountLinkRefusal.INVALID_STATE)));
	});

	it('aceita só um de dois callbacks simultâneos com o mesmo link', async () => {
		const user = await saveUser();
		identify.mockResolvedValue({ id: user.githubUserId ?? '', login: 'pessoa' });
		const state = await startLink(next());

		const responses = await Promise.all([openCallback({ state, code: CODE }), openCallback({ state, code: CODE })]);

		expect(responses.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([200, 400]);
		expect(identify).toHaveBeenCalledTimes(1);
	});

	it('recusa a confirmação repetida', async () => {
		const token = await authorize(await saveUser(), next());

		await confirm(token).expect(200);
		await confirm(token).expect(400);
	});

	it('recusa link e confirmação expirados', async () => {
		const requests = dataSource.getRepository(AccountLinkRequest);
		const telegramUserId = next();
		const token = await authorize(await saveUser(), telegramUserId);
		await requests.update({ telegramUserId }, { expiresAt: new Date(Date.now() - 1000) });
		await confirm(token).expect(400);

		const other = next();
		const state = await startLink(other);
		await requests.update({ telegramUserId: other }, { expiresAt: new Date(Date.now() - 1000) });
		await openCallback({ state, code: CODE }).expect(400);

		expect(await auditTrail()).toEqual(Array(2).fill(refused(AccountLinkRefusal.EXPIRED)));
	});

	it('um link novo invalida o anterior da mesma pessoa', async () => {
		const telegramUserId = next();
		const old = await startLink(telegramUserId);
		await startLink(telegramUserId);

		await openCallback({ state: old, code: CODE }).expect(400);
		expect(identify).not.toHaveBeenCalled();
	});

	it('recusa conta GitHub desconhecida ou inativa', async () => {
		identify.mockResolvedValueOnce({ id: '999999', login: 'estranho' });
		await openCallback({ state: await startLink(next()), code: CODE }).expect(400);

		const inactive = await saveUser({ status: UserStatus.INACTIVE });
		identify.mockResolvedValueOnce({ id: inactive.githubUserId ?? '', login: 'inativo' });
		await openCallback({ state: await startLink(next()), code: CODE }).expect(400);

		expect(await auditTrail()).toEqual([
			refused(AccountLinkRefusal.UNKNOWN_USER),
			refused(AccountLinkRefusal.INACTIVE_USER),
		]);
	});

	it('recusa quem foi inativado antes de confirmar', async () => {
		const user = await saveUser();
		const token = await authorize(user, next());
		await dataSource.getRepository(User).update({ id: user.id }, { status: UserStatus.INACTIVE });

		await confirm(token).expect(400);

		expect((await storedUser(user.id)).telegramUserId).toBeNull();
		expect(await auditTrail()).toEqual([refused(AccountLinkRefusal.INACTIVE_USER)]);
	});

	it('recusa autorização cancelada e GitHub fora do ar', async () => {
		await openCallback({ state: await startLink(next()), error: 'access_denied' }).expect(400);

		identify.mockRejectedValue(
			new GithubError({
				kind: GithubErrorKind.UNAVAILABLE,
				route: 'GET /user',
				status: 503,
				retryAfterSeconds: null,
			}),
		);
		await openCallback({ state: await startLink(next()), code: CODE }).expect(400);

		expect(await auditTrail()).toEqual([
			refused(AccountLinkRefusal.DENIED),
			refused(AccountLinkRefusal.GITHUB_UNAVAILABLE),
		]);
	});
});

describe('Vínculo existente', () => {
	it('não é trocado por outro Telegram nem por outra conta GitHub', async () => {
		const telegramUserId = next();
		const linked = await saveUser({ telegramUserId });
		identify.mockResolvedValue({ id: linked.githubUserId ?? '', login: 'pessoa' });

		await startRequest(telegramUserId).expect(409);
		await openCallback({ state: await startLink(next()), code: CODE }).expect(400);

		expect((await storedUser(linked.id)).telegramUserId).toBe(telegramUserId);
		expect(await auditTrail()).toEqual(Array(2).fill(refused(AccountLinkRefusal.ALREADY_LINKED)));
	});

	it('não é trocado quando o Telegram é vinculado a outra pessoa antes da confirmação', async () => {
		const user = await saveUser();
		const telegramUserId = next();
		const token = await authorize(user, telegramUserId);
		await saveUser({ telegramUserId });

		await confirm(token).expect(400);

		expect((await storedUser(user.id)).telegramUserId).toBeNull();
		expect(await auditTrail()).toEqual([refused(AccountLinkRefusal.ALREADY_LINKED)]);
	});

	it('pode ser refeito depois de desvincular', async () => {
		const telegramUserId = next();
		const user = await saveUser({ telegramUserId });

		await unlink(telegramUserId).expect(204);
		await unlink(telegramUserId).expect(404);
		expect((await storedUser(user.id)).telegramUserId).toBeNull();

		const another = next();
		await confirm(await authorize(user, another)).expect(200);
		expect((await storedUser(user.id)).telegramUserId).toBe(another);
		expect((await auditTrail()).map(([action]) => action)).toEqual([
			AuditAction.TELEGRAM_UNLINKED,
			AuditAction.TELEGRAM_LINKED,
		]);
	});
});

describe('Proteção das rotas', () => {
	it('início e desvinculação exigem o token de serviço', async () => {
		await startRequest(next(), 'token-errado').expect(401);
		await request(app.getHttpServer()).post(ROUTE).send({ telegramUserId: next() }).expect(401);
		await request(app.getHttpServer()).delete(`${ROUTE}/${next()}`).expect(401);
	});

	it.each([[123], ['0'], ['abc'], ['1234567890123456789'], [undefined]])('recusa o ID %j', async (telegramUserId) => {
		await startRequest(telegramUserId).expect(400);
	});

	it('limita o início por pessoa, e não pelo IP do n8n', async () => {
		const telegramUserId = next();
		for (let hit = 0; hit < ACCOUNT_LINK_RATE_LIMIT.limit; hit += 1) {
			await startRequest(telegramUserId).expect(201);
		}

		await startRequest(telegramUserId).expect(429);
		await startRequest(next()).expect(201);
	});

	it('limita o callback pelo IP real atrás do proxy', async () => {
		for (let hit = 0; hit < ACCOUNT_LINK_RATE_LIMIT.limit; hit += 1) {
			await openCallback({}).expect(400);
		}

		await openCallback({}).expect(429);
		clientIp = `203.0.113.${next()}`;
		await openCallback({}).expect(400);
	});
});
