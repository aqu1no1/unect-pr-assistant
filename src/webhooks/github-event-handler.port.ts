import type { JobContext } from '@/queues/job-context.js';

export const GITHUB_EVENT_HANDLER = Symbol('GITHUB_EVENT_HANDLER');

export interface GithubEventHandler {
	process(webhookEventId: string, context: JobContext): Promise<void>;
}
