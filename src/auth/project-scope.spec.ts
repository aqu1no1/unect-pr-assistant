import { projectAccessCondition } from './project-scope.js';

describe('projectAccessCondition', () => {
	it('monta a condição com as colunas informadas', () => {
		const sql = projectAccessCondition('repository.project_id', 'notification.recipient_user_id');

		expect(sql).toContain('scope_project.id = repository.project_id');
		expect(sql).toContain('scope_user.id = notification.recipient_user_id');
		expect(sql).toContain('scope_member.status = :scopeActiveMember');
	});

	it.each(['project.id; DROP TABLE users', 'p.id OR 1=1', "p.id'", 'a.b.c'])(
		'recusa coluna fora do formato: %s',
		(column) => {
			expect(() => projectAccessCondition(column, 'u.id')).toThrow('Coluna de escopo inválida');
			expect(() => projectAccessCondition('p.id', column)).toThrow('Coluna de escopo inválida');
		},
	);
});
