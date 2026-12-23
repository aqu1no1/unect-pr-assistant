export const ACCOUNT_LINK_RATE_LIMIT = { name: 'account-links', limit: 10, ttl: 60_000 };

export const GITHUB_WEBHOOK_RATE_LIMIT = { name: 'github-webhook', limit: 600, ttl: 60_000 };

export const RATE_LIMITS = [ACCOUNT_LINK_RATE_LIMIT, GITHUB_WEBHOOK_RATE_LIMIT];

export function onlyRateLimit(name: string): Record<string, boolean> {
	return Object.fromEntries(RATE_LIMITS.filter((limit) => limit.name !== name).map((limit) => [limit.name, true]));
}
