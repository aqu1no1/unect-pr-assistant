import { InMemoryResourceLock } from './in-memory-resource-lock.js';
import { pullRequestLockKey, ResourceLockedError } from './resource-lock.js';

describe('InMemoryResourceLock', () => {
	it('recusa a segunda execução da mesma chave enquanto a primeira roda', async () => {
		const lock = new InMemoryResourceLock();
		let release: (() => void) | undefined;
		const first = lock.runExclusive(
			'chave',
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		);

		await expect(lock.runExclusive('chave', () => Promise.resolve())).rejects.toBeInstanceOf(ResourceLockedError);

		release?.();
		await first;
		await expect(lock.runExclusive('chave', () => Promise.resolve('ok'))).resolves.toBe('ok');
	});

	it('libera a chave quando a ação falha', async () => {
		const lock = new InMemoryResourceLock();

		await expect(lock.runExclusive('chave', () => Promise.reject(new Error('falhou')))).rejects.toThrow('falhou');
		await expect(lock.runExclusive('chave', () => Promise.resolve('ok'))).resolves.toBe('ok');
	});

	it('não trava chaves diferentes entre si', async () => {
		const lock = new InMemoryResourceLock();

		const results = await Promise.all([
			lock.runExclusive(pullRequestLockKey('repo', 1), () => Promise.resolve(1)),
			lock.runExclusive(pullRequestLockKey('repo', 2), () => Promise.resolve(2)),
		]);

		expect(results).toEqual([1, 2]);
	});
});

describe('pullRequestLockKey', () => {
	it('usa - como separador do ID', () => {
		expect(pullRequestLockKey('0190', 7)).toBe('lock:pr-0190-7');
	});
});
