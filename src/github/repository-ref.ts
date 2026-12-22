import type { GithubRepositoryRef } from './github-read.port.js';

export function toRepositoryRef(fullName: string): GithubRepositoryRef {
	const [owner, name] = fullName.split('/');
	return { owner, name };
}
