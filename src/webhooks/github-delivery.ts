import { GithubEvent } from './enums/github-event.enum.js';

const DELIVERY_ID = /^[A-Za-z0-9-]{1,64}$/;
const EVENT_NAME = /^[a-z_]{1,50}$/;
const ACTION = /^[a-z_]{1,50}$/;
const COMMIT_SHA = /^[0-9a-f]{40,64}$/;
const MAX_PULL_REQUEST_NUMBER = 2_147_483_647;

export interface HeaderReader {
	get(name: string): string | null | undefined;
}

export interface GithubDeliveryHeaders {
	deliveryId: string | null;
	event: string | null;
}

export interface GithubPayload {
	action: string | null;
	installationId: string | null;
	githubRepositoryId: string | null;
	pullRequestNumber: number | null;
	headSha: string | null;
}

function matching(value: unknown, pattern: RegExp): string | null {
	return typeof value === 'string' && pattern.test(value) ? value : null;
}

function read(value: unknown, ...path: string[]): unknown {
	let current = value;
	for (const key of path) {
		if (typeof current !== 'object' || current === null) {
			return undefined;
		}
		current = Reflect.get(current, key);
	}
	return current;
}

function githubId(value: unknown): string | null {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : null;
}

function pullRequestNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_PULL_REQUEST_NUMBER
		? value
		: null;
}

export function isSupportedEvent(event: string): event is GithubEvent {
	return Object.values<string>(GithubEvent).includes(event);
}

function headSha(event: string, payload: unknown): unknown {
	if (!isSupportedEvent(event)) {
		return undefined;
	}
	switch (event) {
		case GithubEvent.CHECK_RUN:
			return read(payload, 'check_run', 'head_sha');
		case GithubEvent.CHECK_SUITE:
			return read(payload, 'check_suite', 'head_sha');
		case GithubEvent.STATUS:
			return read(payload, 'sha');
		default:
			return read(payload, 'pull_request', 'head', 'sha');
	}
}

export function readDeliveryHeaders(headers: HeaderReader): GithubDeliveryHeaders {
	return {
		deliveryId: matching(headers.get('x-github-delivery'), DELIVERY_ID),
		event: matching(headers.get('x-github-event'), EVENT_NAME),
	};
}

export function readGithubPayload(event: string, payload: unknown): GithubPayload {
	return {
		action: matching(read(payload, 'action'), ACTION),
		installationId: githubId(read(payload, 'installation', 'id')),
		githubRepositoryId: githubId(read(payload, 'repository', 'id')),
		pullRequestNumber: pullRequestNumber(read(payload, 'pull_request', 'number')),
		headSha: matching(headSha(event, payload), COMMIT_SHA),
	};
}
