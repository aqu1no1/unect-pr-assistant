import type { RetentionResult } from './retention.service.js';

export const RETENTION_HANDLER = Symbol('RETENTION_HANDLER');

export interface RetentionHandler {
	purge(now?: Date): Promise<RetentionResult>;
}
