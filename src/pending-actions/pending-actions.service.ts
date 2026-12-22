import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource } from '@nestjs/typeorm';
import { In, type DataSource, type EntityManager } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { PullRequest } from '@/pull-requests/entities/pull-request.entity.js';
import { User } from '@/users/entities/user.entity.js';
import { PendingAction } from './entities/pending-action.entity.js';
import { PendingActionStatus } from './enums/pending-action-status.enum.js';
import { ResponsibleKind } from './enums/responsible-kind.enum.js';
import { PENDING_ACTION_EVENTS, PendingActionEvent } from './events/pending-action.events.js';
import { evaluatePendingActions } from './rules/evaluate-pending-actions.js';
import type { PullRequestFacts } from './rules/pull-request-facts.js';
import { reconcilePendingActions, type NewPendingAction } from './rules/reconcile-pending-actions.js';

interface EmittedEvent {
	name: (typeof PENDING_ACTION_EVENTS)[keyof typeof PENDING_ACTION_EVENTS];
	pendingActionId: string;
}

interface ReturnedId {
	id: string;
}

@Injectable()
export class PendingActionsService {
	private readonly logger = new Logger(PendingActionsService.name);

	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly events: EventEmitter2,
	) {}

	async recalculate(pullRequestId: string, facts: PullRequestFacts): Promise<void> {
		const evaluation = evaluatePendingActions(facts);
		const emitted = await this.dataSource.transaction(async (manager) => {
			await manager.findOneOrFail(PullRequest, {
				where: { id: pullRequestId },
				select: { id: true },
				lock: { mode: 'pessimistic_write' },
			});
			const existing = await manager.find(PendingAction, {
				where: { pullRequestId },
				select: {
					id: true,
					type: true,
					responsibleKind: true,
					responsibleGithubId: true,
					cycle: true,
					status: true,
				},
			});
			const changes = reconcilePendingActions(pullRequestId, evaluation, existing, new Date());
			const created = await this.create(manager, pullRequestId, changes.toCreate);
			const resolved = await this.resolve(manager, changes.toResolve);
			return [
				...created.map((id) => ({ name: PENDING_ACTION_EVENTS.CREATED, pendingActionId: id })),
				...resolved.map((id) => ({ name: PENDING_ACTION_EVENTS.RESOLVED, pendingActionId: id })),
			];
		});
		this.emit(emitted);
		if (evaluation.undetermined.length > 0) {
			this.logger.debug(
				{ pullRequestId, undetermined: evaluation.undetermined },
				'Pendências sem dados suficientes',
			);
		}
	}

	private async create(
		manager: EntityManager,
		pullRequestId: string,
		actions: NewPendingAction[],
	): Promise<string[]> {
		if (actions.length === 0) {
			return [];
		}
		const users = await this.usersByGithubId(manager, actions);
		const result = await manager
			.createQueryBuilder()
			.insert()
			.into(PendingAction)
			.values(
				actions.map((action) => ({
					id: uuidv7(),
					pullRequestId,
					responsibleKind: action.responsible.kind,
					responsibleGithubId: action.responsible.githubId,
					responsibleUserId:
						action.responsible.kind === ResponsibleKind.USER
							? (users.get(action.responsible.githubId) ?? null)
							: null,
					type: action.type,
					cycle: action.cycle,
					pendingSince: action.pendingSince,
					dedupKey: action.dedupKey,
				})),
			)
			.orIgnore()
			.returning(['id'])
			.execute();
		const rows: ReturnedId[] = result.raw;
		return rows.map(({ id }) => id);
	}

	private async resolve(manager: EntityManager, ids: string[]): Promise<string[]> {
		if (ids.length === 0) {
			return [];
		}
		const result = await manager
			.createQueryBuilder()
			.update(PendingAction)
			.set({ status: PendingActionStatus.RESOLVED, resolvedAt: new Date() })
			.where('id IN (:...ids)', { ids })
			.andWhere('status = :open', { open: PendingActionStatus.OPEN })
			.returning(['id'])
			.execute();
		const rows: ReturnedId[] = result.raw;
		return rows.map(({ id }) => id);
	}

	private async usersByGithubId(manager: EntityManager, actions: NewPendingAction[]): Promise<Map<string, string>> {
		const githubIds = [
			...new Set(
				actions
					.filter((action) => action.responsible.kind === ResponsibleKind.USER)
					.map((action) => action.responsible.githubId),
			),
		];
		if (githubIds.length === 0) {
			return new Map();
		}
		const users = await manager.find(User, {
			where: { githubUserId: In(githubIds) },
			select: { id: true, githubUserId: true },
		});
		return new Map(users.map((found) => [found.githubUserId ?? '', found.id]));
	}

	private emit(events: EmittedEvent[]): void {
		for (const { name, pendingActionId } of events) {
			this.events.emit(name, new PendingActionEvent(pendingActionId));
		}
	}
}
