import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThan, QueryFailedError, type DataSource, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { AuditLog } from '@/audit/entities/audit-log.entity.js';
import { AuditAction } from '@/audit/enums/audit-action.enum.js';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { GITHUB_OAUTH_PORT, type GithubOauthPort } from '@/github/github-oauth.port.js';
import type { GithubUserRef } from '@/github/github-read.port.js';
import { GithubError } from '@/github/github.error.js';
import { User } from '@/users/entities/user.entity.js';
import { UserStatus } from '@/users/enums/user-status.enum.js';
import { CALLBACK_PATH } from './account-links.constants.js';
import { AccountLinkRequest } from './entities/account-link-request.entity.js';
import { AccountLinkRefusal } from './enums/account-link-refusal.enum.js';
import type { LinkOutcome } from './link-page.js';
import { createLinkToken, hashLinkToken, isLinkToken } from './link-token.js';

const MINUTE_MS = 60_000;
const UNIQUE_VIOLATION = '23505';

export interface AccountLinkStart {
	url: string;
	expiresAt: Date;
}

export interface OauthCallback {
	state: unknown;
	code: unknown;
}

interface RefusalContext {
	requestId?: string;
	userId?: string;
}

function isUniqueViolation(error: unknown): boolean {
	if (!(error instanceof QueryFailedError)) {
		return false;
	}
	const cause: unknown = error.driverError;
	return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === UNIQUE_VIOLATION;
}

@Injectable()
export class AccountLinksService {
	private readonly logger = new Logger(AccountLinksService.name);

	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		@InjectRepository(AccountLinkRequest) private readonly requests: Repository<AccountLinkRequest>,
		@InjectRepository(User) private readonly users: Repository<User>,
		@InjectRepository(AuditLog) private readonly auditLogs: Repository<AuditLog>,
		@Inject(GITHUB_OAUTH_PORT) private readonly github: GithubOauthPort,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async start(telegramUserId: string): Promise<AccountLinkStart> {
		const linked = await this.users.findOneBy({ telegramUserId });
		if (linked !== null) {
			await this.refuse(AccountLinkRefusal.ALREADY_LINKED, { userId: linked.id });
			throw new ConflictException({ code: AccountLinkRefusal.ALREADY_LINKED });
		}
		const state = createLinkToken();
		const now = Date.now();
		const ttlMs = this.config.get('TELEGRAM_LINK_TOKEN_TTL_MINUTES', { infer: true }) * MINUTE_MS;
		const expiresAt = new Date(now + ttlMs);
		await this.requests.delete({ expiresAt: LessThan(new Date(now)) });
		await this.requests.upsert(
			{
				id: uuidv7(),
				telegramUserId,
				stateHash: hashLinkToken(state),
				confirmationHash: null,
				userId: null,
				expiresAt,
				consumedAt: null,
				createdAt: new Date(now),
			},
			['telegramUserId'],
		);
		return { url: this.github.authorizationUrl({ state, redirectUri: this.redirectUri() }), expiresAt };
	}

	async identify({ state, code }: OauthCallback): Promise<LinkOutcome> {
		if (!isLinkToken(state)) {
			return this.refuse(AccountLinkRefusal.INVALID_STATE);
		}
		const stateHash = hashLinkToken(state);
		const consumed = await this.requests.update(
			{ stateHash, consumedAt: IsNull(), expiresAt: MoreThan(new Date()) },
			{ consumedAt: new Date() },
		);
		const request = await this.requests.findOneBy({ stateHash });
		if (request === null) {
			return this.refuse(AccountLinkRefusal.INVALID_STATE);
		}
		const requestId = request.id;
		if (consumed.affected !== 1) {
			const reason = request.consumedAt === null ? AccountLinkRefusal.EXPIRED : AccountLinkRefusal.INVALID_STATE;
			return this.refuse(reason, { requestId });
		}
		if (typeof code !== 'string' || code.length === 0) {
			return this.refuse(AccountLinkRefusal.DENIED, { requestId });
		}
		const account = await this.identifyOnGithub(code);
		if (account === null) {
			return this.refuse(AccountLinkRefusal.GITHUB_UNAVAILABLE, { requestId });
		}
		const user = await this.users.findOneBy({ githubUserId: account.id });
		if (user === null) {
			return this.refuse(AccountLinkRefusal.UNKNOWN_USER, { requestId });
		}
		if (user.status !== UserStatus.ACTIVE) {
			return this.refuse(AccountLinkRefusal.INACTIVE_USER, { requestId, userId: user.id });
		}
		if (user.telegramUserId !== null) {
			return this.refuse(AccountLinkRefusal.ALREADY_LINKED, { requestId, userId: user.id });
		}
		const token = createLinkToken();
		await this.requests.update({ id: requestId }, { confirmationHash: hashLinkToken(token), userId: user.id });
		return { status: 'confirm', token, telegramUserId: request.telegramUserId, githubLogin: account.login };
	}

	async confirm(token: unknown): Promise<LinkOutcome> {
		if (!isLinkToken(token)) {
			return this.refuse(AccountLinkRefusal.INVALID_STATE);
		}
		const request = await this.requests.findOneBy({ confirmationHash: hashLinkToken(token) });
		if (request === null || request.userId === null) {
			return this.refuse(AccountLinkRefusal.INVALID_STATE);
		}
		const context = { requestId: request.id, userId: request.userId };
		if (request.expiresAt.getTime() <= Date.now()) {
			return this.refuse(AccountLinkRefusal.EXPIRED, context);
		}
		const refusal = await this.link(request.id, request.userId, request.telegramUserId);
		return refusal === null ? { status: 'linked' } : this.refuse(refusal, context);
	}

	async unlink(telegramUserId: string): Promise<void> {
		await this.dataSource.transaction(async (manager) => {
			const user = await manager.findOneBy(User, { telegramUserId });
			const unlinked =
				user === null
					? null
					: await manager.update(User, { id: user.id, telegramUserId }, { telegramUserId: null });
			if (user === null || unlinked?.affected !== 1) {
				throw new NotFoundException();
			}
			await manager.save(AuditLog, this.userAudit(AuditAction.TELEGRAM_UNLINKED, user.id));
		});
	}

	private async link(requestId: string, userId: string, telegramUserId: string): Promise<AccountLinkRefusal | null> {
		try {
			return await this.dataSource.transaction(async (manager) => {
				const claimed = await manager.delete(AccountLinkRequest, { id: requestId });
				if (claimed.affected !== 1) {
					return AccountLinkRefusal.INVALID_STATE;
				}
				const linked = await manager.update(
					User,
					{ id: userId, status: UserStatus.ACTIVE, telegramUserId: IsNull() },
					{ telegramUserId },
				);
				if (linked.affected !== 1) {
					const active = await manager.existsBy(User, { id: userId, status: UserStatus.ACTIVE });
					return active ? AccountLinkRefusal.ALREADY_LINKED : AccountLinkRefusal.INACTIVE_USER;
				}
				await manager.save(AuditLog, this.userAudit(AuditAction.TELEGRAM_LINKED, userId));
				return null;
			});
		} catch (error) {
			if (isUniqueViolation(error)) {
				return AccountLinkRefusal.ALREADY_LINKED;
			}
			throw error;
		}
	}

	private async identifyOnGithub(code: string): Promise<GithubUserRef | null> {
		try {
			return await this.github.identify({ code, redirectUri: this.redirectUri() });
		} catch (error) {
			if (!(error instanceof GithubError)) {
				throw error;
			}
			this.logger.warn(
				{ kind: error.kind, route: error.route, status: error.status },
				'Falha no OAuth do GitHub',
			);
			return null;
		}
	}

	private async refuse(reason: AccountLinkRefusal, { requestId, userId }: RefusalContext = {}): Promise<LinkOutcome> {
		await this.auditLogs.save(
			this.auditLogs.create({
				actorUserId: userId ?? null,
				action: AuditAction.TELEGRAM_LINK_REFUSED,
				resourceType: 'account_link_request',
				resourceId: requestId ?? null,
				metadata: { reason },
			}),
		);
		return { status: 'refused', reason };
	}

	private userAudit(action: AuditAction, userId: string): AuditLog {
		return this.auditLogs.create({ actorUserId: userId, action, resourceType: 'user', resourceId: userId });
	}

	private redirectUri(): string {
		return new URL(CALLBACK_PATH, this.config.get('APP_PUBLIC_URL', { infer: true })).toString();
	}
}
