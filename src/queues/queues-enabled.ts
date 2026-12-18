export function queuesEnabled(env: NodeJS.ProcessEnv): boolean {
	return env.QUEUES_ENABLED?.toLowerCase() !== 'false';
}
