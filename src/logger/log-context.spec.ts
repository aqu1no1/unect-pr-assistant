import { Writable } from 'node:stream';
import { PinoLogger } from 'nestjs-pino';
import { runJob } from '@/queues/run-job.js';
import { fakeJob } from '@/queues/testing/fake-job.js';
import { LogContextBinder } from './log-context.binder.js';
import { runInLogContext, setLogContextRunner } from './log-context.js';

function captureLogs(): { stream: Writable; lines: string[] } {
	const lines: string[] = [];
	const stream = new Writable({
		write(chunk: Buffer, _encoding, callback) {
			lines.push(chunk.toString());
			callback();
		},
	});
	return { stream, lines };
}

afterEach(() => {
	setLogContextRunner(null);
});

describe('runInLogContext', () => {
	it('só executa a ação quando nenhum logger foi ligado', () => {
		expect(runInLogContext({ correlationId: 'c-1' }, () => 'ok')).toBe('ok');
	});

	it('leva o correlation ID do job a todo log feito dentro dele', async () => {
		const { stream, lines } = captureLogs();
		const pino = new PinoLogger({ pinoHttp: [{ level: 'info' }, stream] });
		const binder = new LogContextBinder(pino);
		binder.onModuleInit();

		await runJob(fakeJob('SEND', { correlationId: 'entrega-123' }, { queueName: 'notifications' }), 'token', () => {
			pino.info('dentro do job');
			return Promise.resolve();
		});
		pino.info('fora do job');

		const [inside, outside] = lines.map((line): Record<string, unknown> => JSON.parse(line));
		expect(inside).toMatchObject({
			correlationId: 'entrega-123',
			queue: 'notifications',
			jobId: 'SEND-1',
			job: 'SEND',
			msg: 'dentro do job',
		});
		expect(outside).not.toHaveProperty('correlationId');
		binder.onModuleDestroy();
	});
});
