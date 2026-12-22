import { GLOBAL_PREFIX } from '@/app.setup.js';

export const ACCOUNT_LINKS_ROUTE = 'telegram-links';

export const CALLBACK_PATH = `/${GLOBAL_PREFIX}/${ACCOUNT_LINKS_ROUTE}/callback`;

export const ACCOUNT_LINK_RATE_LIMIT = { name: 'account-links', limit: 10, ttl: 60_000 };
