import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import type { ExpectedPendingAction, PendingActionEvaluation } from './evaluate-pending-actions.js';
import { reconcilePendingActions, type ExistingPendingAction } from './reconcile-pending-actions.js';

const PULL_REQUEST_ID = '019b0000-0000-7000-8000-000000000001';
const OBSERVED_AT = new Date('2026-12-21T09:00:00Z');
const REQUESTED_AT = new Date('2026-12-20T10:00:00Z');

const review: ExpectedPendingAction = {
	type: PendingActionType.REVIEW,
	responsible: { kind: ResponsibleKind.USER, githubId: '20' },
	since: null,
};

function evaluation(
	expected: ExpectedPendingAction[],
	undetermined: PendingActionType[] = [],
): PendingActionEvaluation {
	return { expected, undetermined };
}

function existing(overrides: Partial<ExistingPendingAction> = {}): ExistingPendingAction {
	return {
		id: 'pa-1',
		type: PendingActionType.REVIEW,
		responsibleKind: ResponsibleKind.USER,
		responsibleGithubId: '20',
		cycle: 1,
		status: PendingActionStatus.OPEN,
		...overrides,
	};
}

describe('reconcilePendingActions', () => {
	it('cria a pendência nova no primeiro ciclo', () => {
		const changes = reconcilePendingActions(PULL_REQUEST_ID, evaluation([review]), [], OBSERVED_AT);

		expect(changes).toEqual({
			toCreate: [
				{
					type: PendingActionType.REVIEW,
					responsible: review.responsible,
					cycle: 1,
					pendingSince: OBSERVED_AT,
					dedupKey: `REVIEW:${PULL_REQUEST_ID}:user-20:1`,
				},
			],
			toResolve: [],
		});
	});

	it('conta o prazo a partir do pedido quando ele é conhecido', () => {
		const changes = reconcilePendingActions(
			PULL_REQUEST_ID,
			evaluation([{ ...review, since: REQUESTED_AT }]),
			[],
			OBSERVED_AT,
		);

		expect(changes.toCreate[0].pendingSince).toEqual(REQUESTED_AT);
	});

	it('não recria a pendência que continua aberta quando o mesmo evento se repete', () => {
		const changes = reconcilePendingActions(
			PULL_REQUEST_ID,
			evaluation([review, review]),
			[existing()],
			OBSERVED_AT,
		);

		expect(changes).toEqual({ toCreate: [], toResolve: [] });
	});

	it('encerra a pendência que deixou de existir', () => {
		const changes = reconcilePendingActions(PULL_REQUEST_ID, evaluation([]), [existing()], OBSERVED_AT);

		expect(changes).toEqual({ toCreate: [], toResolve: ['pa-1'] });
	});

	it('abre um ciclo novo, com dedup_key nova, depois de a anterior ser encerrada', () => {
		const changes = reconcilePendingActions(
			PULL_REQUEST_ID,
			evaluation([review]),
			[
				existing({ cycle: 1, status: PendingActionStatus.RESOLVED }),
				existing({ id: 'pa-2', cycle: 2, status: PendingActionStatus.RESOLVED }),
			],
			OBSERVED_AT,
		);

		expect(changes.toCreate.map(({ cycle, dedupKey }) => ({ cycle, dedupKey }))).toEqual([
			{ cycle: 3, dedupKey: `REVIEW:${PULL_REQUEST_ID}:user-20:3` },
		]);
	});

	it('separa os ciclos por responsável e por tipo', () => {
		const team: ExpectedPendingAction = {
			type: PendingActionType.REVIEW,
			responsible: { kind: ResponsibleKind.TEAM, githubId: '20' },
			since: null,
		};

		const changes = reconcilePendingActions(
			PULL_REQUEST_ID,
			evaluation([team]),
			[existing({ status: PendingActionStatus.RESOLVED, cycle: 4 })],
			OBSERVED_AT,
		);

		expect(changes.toCreate[0].dedupKey).toBe(`REVIEW:${PULL_REQUEST_ID}:team-20:1`);
	});

	it('mantém aberta a pendência cujo dado ficou desconhecido', () => {
		const conflict = existing({ id: 'pa-3', type: PendingActionType.CONFLICT, responsibleGithubId: '10' });

		const changes = reconcilePendingActions(
			PULL_REQUEST_ID,
			evaluation([], [PendingActionType.CONFLICT]),
			[conflict],
			OBSERVED_AT,
		);

		expect(changes).toEqual({ toCreate: [], toResolve: [] });
	});
});
