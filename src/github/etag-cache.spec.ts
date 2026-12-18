import { EtagCache, type CachedResponse } from './etag-cache.js';

function entry(etag: string): CachedResponse {
	return { etag, status: 200, url: 'https://api.github.test/x', headers: {}, data: { etag } };
}

describe('EtagCache', () => {
	it('descarta a entrada usada há mais tempo quando passa do limite', () => {
		const cache = new EtagCache(2);
		cache.set('a', entry('1'));
		cache.set('b', entry('2'));
		cache.get('a');
		cache.set('c', entry('3'));

		expect(cache.size).toBe(2);
		expect(cache.get('a')?.etag).toBe('1');
		expect(cache.get('b')).toBeUndefined();
		expect(cache.get('c')?.etag).toBe('3');
	});
});
