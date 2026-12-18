import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';

export interface FakeRequest {
	user?: AuthenticatedUser;
	params: Record<string, string>;
}

export function httpContext(
	controller: new () => object,
	handlerName: string,
	request: FakeRequest,
): ExecutionContextHost {
	const handler: unknown = Reflect.get(controller.prototype, handlerName);
	if (typeof handler !== 'function') {
		throw new Error(`Handler inexistente: ${handlerName}`);
	}
	return new ExecutionContextHost([request, {}, () => undefined], controller, handler);
}
