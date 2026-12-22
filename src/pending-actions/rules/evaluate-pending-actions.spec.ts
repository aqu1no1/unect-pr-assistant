import { PendingActionType } from '@/pending-actions/enums/pending-action-type.enum.js';
import { ResponsibleKind } from '@/pending-actions/enums/responsible-kind.enum.js';
import { PullRequestState } from '@/pull-requests/enums/pull-request-state.enum.js';
import { ReviewState } from '@/pull-requests/enums/review-state.enum.js';
import { evaluatePendingActions, type ExpectedPendingAction } from './evaluate-pending-actions.js';
import { CheckOutcome, type BranchRulesFact, type PullRequestFacts, type ReviewFact } from './pull-request-facts.js';

const AUTHOR = '10';
const REVIEWER = '20';
const OTHER_REVIEWER = '30';
const HEAD = 'b'.repeat(40);
const OLD_HEAD = 'a'.repeat(40);
const SUBMITTED_AT = new Date('2026-12-20T10:00:00Z');

const verifiedRules: BranchRulesFact = {
	requiredApprovingReviewCount: 1,
	requiredStatusChecks: [],
	requireCodeOwnerReview: false,
	requireLastPushApproval: false,
	requireConversationResolution: false,
	mergeQueue: false,
	unverifiableRules: [],
};

function facts(overrides: Partial<PullRequestFacts> = {}): PullRequestFacts {
	return {
		state: PullRequestState.OPEN,
		draft: false,
		authorGithubId: AUTHOR,
		headSha: HEAD,
		mergeable: true,
		mergeableState: 'clean',
		requestedUserIds: [],
		requestedTeamIds: [],
		reviews: [],
		checks: [],
		requiredChecks: [],
		branchRules: null,
		requiredApprovals: 1,
		mergeOwnerGithubId: null,
		...overrides,
	};
}

function review(state: ReviewState, overrides: Partial<ReviewFact> = {}): ReviewFact {
	return { reviewerGithubId: REVIEWER, state, commitId: HEAD, submittedAt: SUBMITTED_AT, ...overrides };
}

function ofType(expected: ExpectedPendingAction[], type: PendingActionType): ExpectedPendingAction[] {
	return expected.filter((action) => action.type === type);
}

function readyToMerge(overrides: Partial<PullRequestFacts> = {}): PullRequestFacts {
	return facts({
		reviews: [review(ReviewState.APPROVED)],
		checks: [{ name: 'ci', outcome: CheckOutcome.SUCCESS }],
		branchRules: verifiedRules,
		...overrides,
	});
}

describe('evaluatePendingActions', () => {
	describe('review pedida', () => {
		it('cobra a pessoa que ainda não enviou a review', () => {
			const { expected } = evaluatePendingActions(facts({ requestedUserIds: [REVIEWER] }));

			expect(ofType(expected, PendingActionType.REVIEW)).toEqual([
				{
					type: PendingActionType.REVIEW,
					responsible: { kind: ResponsibleKind.USER, githubId: REVIEWER },
					since: null,
				},
			]);
		});

		it('deixa a review pedida a um time como pendência do time, sem escolher uma pessoa', () => {
			const { expected } = evaluatePendingActions(facts({ requestedTeamIds: ['77'] }));

			expect(ofType(expected, PendingActionType.REVIEW)).toEqual([
				{
					type: PendingActionType.REVIEW,
					responsible: { kind: ResponsibleKind.TEAM, githubId: '77' },
					since: null,
				},
			]);
		});

		it('não cobra review em draft', () => {
			const { expected } = evaluatePendingActions(
				facts({ draft: true, requestedUserIds: [REVIEWER], requestedTeamIds: ['77'] }),
			);

			expect(ofType(expected, PendingActionType.REVIEW)).toEqual([]);
		});
	});

	describe('changes requested', () => {
		it('cobra o autor desde o envio da review', () => {
			const { expected } = evaluatePendingActions(facts({ reviews: [review(ReviewState.CHANGES_REQUESTED)] }));

			expect(ofType(expected, PendingActionType.CHANGES)).toEqual([
				{
					type: PendingActionType.CHANGES,
					responsible: { kind: ResponsibleKind.USER, githubId: AUTHOR },
					since: SUBMITTED_AT,
				},
			]);
		});

		it('ignora o pedido de correção substituído por uma aprovação posterior', () => {
			const { expected } = evaluatePendingActions(
				facts({
					reviews: [
						review(ReviewState.CHANGES_REQUESTED),
						review(ReviewState.APPROVED, { submittedAt: new Date('2026-12-20T11:00:00Z') }),
					],
				}),
			);

			expect(ofType(expected, PendingActionType.CHANGES)).toEqual([]);
		});

		it('não deixa um comentário posterior apagar o pedido de correção', () => {
			const { expected } = evaluatePendingActions(
				facts({
					reviews: [
						review(ReviewState.CHANGES_REQUESTED),
						review(ReviewState.COMMENTED, { submittedAt: new Date('2026-12-20T11:00:00Z') }),
					],
				}),
			);

			expect(ofType(expected, PendingActionType.CHANGES)).toHaveLength(1);
		});
	});

	describe('novo push depois de changes requested', () => {
		it('devolve a pendência ao revisor que pediu a correção', () => {
			const { expected } = evaluatePendingActions(
				facts({ reviews: [review(ReviewState.CHANGES_REQUESTED, { commitId: OLD_HEAD })] }),
			);

			expect(ofType(expected, PendingActionType.CHANGES)).toEqual([]);
			expect(ofType(expected, PendingActionType.REVIEW)).toEqual([
				{
					type: PendingActionType.REVIEW,
					responsible: { kind: ResponsibleKind.USER, githubId: REVIEWER },
					since: null,
				},
			]);
		});

		it('não duplica a review quando o revisor também foi pedido de novo', () => {
			const { expected } = evaluatePendingActions(
				facts({
					requestedUserIds: [REVIEWER],
					reviews: [review(ReviewState.CHANGES_REQUESTED, { commitId: OLD_HEAD })],
				}),
			);

			expect(ofType(expected, PendingActionType.REVIEW)).toHaveLength(1);
		});
	});

	describe('conflito', () => {
		it('cobra o autor quando o conflito está confirmado', () => {
			const { expected } = evaluatePendingActions(facts({ mergeable: false }));

			expect(ofType(expected, PendingActionType.CONFLICT)).toEqual([
				{
					type: PendingActionType.CONFLICT,
					responsible: { kind: ResponsibleKind.USER, githubId: AUTHOR },
					since: null,
				},
			]);
		});

		it('não cobra enquanto o mergeable é desconhecido', () => {
			const { expected, undetermined } = evaluatePendingActions(facts({ mergeable: null }));

			expect(ofType(expected, PendingActionType.CONFLICT)).toEqual([]);
			expect(undetermined).toContain(PendingActionType.CONFLICT);
		});
	});

	describe('checks', () => {
		it('cobra o autor quando um check falha', () => {
			const { expected } = evaluatePendingActions(
				facts({
					checks: [
						{ name: 'lint', outcome: CheckOutcome.SUCCESS },
						{ name: 'test', outcome: CheckOutcome.FAILURE },
					],
				}),
			);

			expect(ofType(expected, PendingActionType.FAILING_CHECKS)).toEqual([
				{
					type: PendingActionType.FAILING_CHECKS,
					responsible: { kind: ResponsibleKind.USER, githubId: AUTHOR },
					since: null,
				},
			]);
		});

		it('só considera os checks obrigatórios do repositório quando configurados', () => {
			const { expected } = evaluatePendingActions(
				facts({
					requiredChecks: ['test'],
					checks: [
						{ name: 'opcional', outcome: CheckOutcome.FAILURE },
						{ name: 'test', outcome: CheckOutcome.SUCCESS },
					],
				}),
			);

			expect(ofType(expected, PendingActionType.FAILING_CHECKS)).toEqual([]);
		});

		it('não cobra check pendente', () => {
			const { expected, undetermined } = evaluatePendingActions(
				facts({ checks: [{ name: 'test', outcome: CheckOutcome.PENDING }] }),
			);

			expect(ofType(expected, PendingActionType.FAILING_CHECKS)).toEqual([]);
			expect(undetermined).toContain(PendingActionType.FAILING_CHECKS);
		});

		it('trata check obrigatório que ainda não apareceu como pendente', () => {
			const { undetermined } = evaluatePendingActions(facts({ requiredChecks: ['test'], checks: [] }));

			expect(undetermined).toContain(PendingActionType.FAILING_CHECKS);
		});
	});

	describe('pronto para merge', () => {
		it('cobra o autor quando aprovação, checks, conflito e regras estão verificados', () => {
			const { expected } = evaluatePendingActions(readyToMerge());

			expect(ofType(expected, PendingActionType.MERGE)).toEqual([
				{
					type: PendingActionType.MERGE,
					responsible: { kind: ResponsibleKind.USER, githubId: AUTHOR },
					since: null,
				},
			]);
		});

		it('cobra o responsável pelo merge configurado no projeto', () => {
			const { expected } = evaluatePendingActions(readyToMerge({ mergeOwnerGithubId: '99' }));

			expect(ofType(expected, PendingActionType.MERGE)[0].responsible.githubId).toBe('99');
		});

		it('não declara pronto só com a aprovação, sem as regras da branch verificadas', () => {
			const { expected, undetermined } = evaluatePendingActions(readyToMerge({ branchRules: null }));

			expect(ofType(expected, PendingActionType.MERGE)).toEqual([]);
			expect(undetermined).toContain(PendingActionType.MERGE);
		});

		it.each([
			['regra não verificável', { branchRules: { ...verifiedRules, unverifiableRules: ['code_scanning'] } }],
			['merge queue', { branchRules: { ...verifiedRules, mergeQueue: true } }],
			['code owners', { branchRules: { ...verifiedRules, requireCodeOwnerReview: true } }],
			['conversas resolvidas', { branchRules: { ...verifiedRules, requireConversationResolution: true } }],
			['mergeable desconhecido', { mergeable: null }],
			['check pendente', { checks: [{ name: 'ci', outcome: CheckOutcome.PENDING }] }],
			['estado do GitHub diferente de clean', { mergeableState: 'blocked' }],
		])('fica desconhecido com %s', (_, overrides: Partial<PullRequestFacts>) => {
			const { expected, undetermined } = evaluatePendingActions(readyToMerge(overrides));

			expect(ofType(expected, PendingActionType.MERGE)).toEqual([]);
			expect(undetermined).toContain(PendingActionType.MERGE);
		});

		it.each([
			['sem aprovação', { reviews: [] }],
			['com changes requested vigente', { reviews: [review(ReviewState.CHANGES_REQUESTED)] }],
			['com conflito', { mergeable: false }],
			['com check falhando', { checks: [{ name: 'ci', outcome: CheckOutcome.FAILURE }] }],
			['em draft', { draft: true }],
			['com menos aprovações que o projeto exige', { requiredApprovals: 2 }],
			[
				'com menos aprovações que a branch exige',
				{ branchRules: { ...verifiedRules, requiredApprovingReviewCount: 2 } },
			],
			[
				'com aprovação anterior ao último push quando a branch exige aprovação do último push',
				{
					reviews: [review(ReviewState.APPROVED, { commitId: OLD_HEAD })],
					branchRules: { ...verifiedRules, requireLastPushApproval: true },
				},
			],
			[
				'com a aprovação do próprio autor',
				{ reviews: [review(ReviewState.APPROVED, { reviewerGithubId: AUTHOR })] },
			],
		])('não está pronto %s', (_, overrides: Partial<PullRequestFacts>) => {
			const { expected, undetermined } = evaluatePendingActions(readyToMerge(overrides));

			expect(ofType(expected, PendingActionType.MERGE)).toEqual([]);
			expect(undetermined).not.toContain(PendingActionType.MERGE);
		});

		it('conta uma aprovação por revisor', () => {
			const { expected } = evaluatePendingActions(
				readyToMerge({
					requiredApprovals: 2,
					reviews: [
						review(ReviewState.APPROVED),
						review(ReviewState.APPROVED, { reviewerGithubId: OTHER_REVIEWER }),
					],
				}),
			);

			expect(ofType(expected, PendingActionType.MERGE)).toHaveLength(1);
		});
	});

	it.each([PullRequestState.CLOSED, PullRequestState.MERGED])('PR %s encerra todas as pendências', (state) => {
		const result = evaluatePendingActions(
			readyToMerge({ state, mergeable: false, requestedUserIds: [REVIEWER], requestedTeamIds: ['77'] }),
		);

		expect(result).toEqual({ expected: [], undetermined: [] });
	});
});
