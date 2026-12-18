export enum GithubErrorKind {
	NOT_FOUND = 'NOT_FOUND',
	FORBIDDEN = 'FORBIDDEN',
	RATE_LIMITED = 'RATE_LIMITED',
	UNAVAILABLE = 'UNAVAILABLE',
	UNEXPECTED = 'UNEXPECTED',
}

export interface GithubErrorDetails {
	kind: GithubErrorKind;
	route: string;
	status: number | null;
	retryAfterSeconds: number | null;
}

export class GithubError extends Error {
	readonly kind: GithubErrorKind;
	readonly route: string;
	readonly status: number | null;
	readonly retryAfterSeconds: number | null;

	constructor({ kind, route, status, retryAfterSeconds }: GithubErrorDetails) {
		super(`GitHub ${kind}: ${route} respondeu ${status ?? 'sem status'}`);
		this.name = 'GithubError';
		this.kind = kind;
		this.route = route;
		this.status = status;
		this.retryAfterSeconds = retryAfterSeconds;
	}
}
