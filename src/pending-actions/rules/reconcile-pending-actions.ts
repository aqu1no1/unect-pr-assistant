import { PendingActionStatus } from '@/pending-actions/enums/pending-action-status.enum.js';
import type { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import type { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import type { PendingActionEvaluation, Responsible } from './evaluate-pending-actions.js';

export interface ExistingPendingAction {
	id: string;
	type: PendingActionType;
	responsibleKind: ResponsibleKind;
	responsibleGithubId: string;
	cycle: number;
	status: PendingActionStatus;
}

export interface NewPendingAction {
	type: PendingActionType;
	responsible: Responsible;
	cycle: number;
	pendingSince: Date;
	dedupKey: string;
}

export interface PendingActionChanges {
	toCreate: NewPendingAction[];
	toResolve: string[];
}

function identity(type: PendingActionType, kind: ResponsibleKind, githubId: string): string {
	return `${type}:${kind}:${githubId}`;
}

export function dedupKey(
	type: PendingActionType,
	pullRequestId: string,
	responsible: Responsible,
	cycle: number,
): string {
	return `${type}:${pullRequestId}:${responsible.kind.toLowerCase()}-${responsible.githubId}:${cycle}`;
}

export function reconcilePendingActions(
	pullRequestId: string,
	evaluation: PendingActionEvaluation,
	existing: ExistingPendingAction[],
	observedAt: Date,
): PendingActionChanges {
	const open = new Map<string, ExistingPendingAction>();
	const lastCycle = new Map<string, number>();
	for (const action of existing) {
		const key = identity(action.type, action.responsibleKind, action.responsibleGithubId);
		lastCycle.set(key, Math.max(lastCycle.get(key) ?? 0, action.cycle));
		if (action.status === PendingActionStatus.OPEN) {
			open.set(key, action);
		}
	}

	const expectedKeys = new Set<string>();
	const toCreate: NewPendingAction[] = [];
	for (const expected of evaluation.expected) {
		const key = identity(expected.type, expected.responsible.kind, expected.responsible.githubId);
		if (expectedKeys.has(key)) {
			continue;
		}
		expectedKeys.add(key);
		if (open.has(key)) {
			continue;
		}
		const cycle = (lastCycle.get(key) ?? 0) + 1;
		toCreate.push({
			type: expected.type,
			responsible: expected.responsible,
			cycle,
			pendingSince: expected.since ?? observedAt,
			dedupKey: dedupKey(expected.type, pullRequestId, expected.responsible, cycle),
		});
	}

	const undetermined = new Set(evaluation.undetermined);
	const toResolve = [...open.entries()]
		.filter(([key, action]) => !expectedKeys.has(key) && !undetermined.has(action.type))
		.map(([, action]) => action.id);

	return { toCreate, toResolve };
}
