import { UnrecoverableError } from 'bullmq';
import { isLastAttempt, jobName } from './job-context.js';

enum Sample {
	FIRST = 'FIRST',
	SECOND = 'SECOND',
}

describe('isLastAttempt', () => {
	it.each([
		[0, 5, false],
		[3, 5, false],
		[4, 5, true],
		[0, 1, true],
	])('com %i tentativas feitas de %i diz %s', (attemptsMade, attempts, expected) => {
		expect(isLastAttempt({ attemptsMade, opts: { attempts } })).toBe(expected);
	});

	it('trata job sem attempts como tentativa única', () => {
		expect(isLastAttempt({ attemptsMade: 0, opts: {} })).toBe(true);
	});
});

describe('jobName', () => {
	it('devolve o tipo do job quando ele é conhecido', () => {
		expect(jobName(Object.values(Sample), { name: 'SECOND', queueName: 'fila' })).toBe(Sample.SECOND);
	});

	it('falha sem nova tentativa com um tipo desconhecido', () => {
		expect(() => jobName(Object.values(Sample), { name: 'OUTRO', queueName: 'fila' })).toThrow(UnrecoverableError);
	});
});
