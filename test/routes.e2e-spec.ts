import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '@/app.module.js';
import { IS_PUBLIC } from '@/auth/decorators/public.decorator.js';
import { Roles } from '@/auth/decorators/roles.decorator.js';

const PUBLIC_ROUTES = [
	'GET health',
	'GET health/live',
	'GET health/ready',
	'GET metrics',
	'POST webhooks/github',
	'POST telegram-links',
	'DELETE telegram-links/:telegramUserId',
	'GET telegram-links/callback',
	'POST telegram-links/confirm',
];

interface Route {
	name: string;
	public: boolean;
	roles: unknown;
}

function joinPath(...parts: unknown[]): string {
	return parts
		.flatMap((part) => (Array.isArray(part) ? part : [part]))
		.filter((part): part is string => typeof part === 'string')
		.map((part) => part.replace(/^\/+|\/+$/g, ''))
		.filter((part) => part.length > 0)
		.join('/');
}

function registeredRoutes(moduleRef: TestingModule): Route[] {
	const reflector = moduleRef.get(Reflector);
	const routes: Route[] = [];
	for (const module of moduleRef.get(ModulesContainer).values()) {
		for (const wrapper of module.controllers.values()) {
			const controller = wrapper.metatype;
			if (typeof controller !== 'function') {
				continue;
			}
			const prototype: Record<string, unknown> = controller.prototype;
			for (const key of Object.getOwnPropertyNames(prototype)) {
				const handler = prototype[key];
				if (key === 'constructor' || typeof handler !== 'function') {
					continue;
				}
				const method: unknown = Reflect.getMetadata(METHOD_METADATA, handler);
				if (typeof method !== 'number') {
					continue;
				}
				const targets = [handler, controller];
				routes.push({
					name: `${RequestMethod[method]} ${joinPath(Reflect.getMetadata(PATH_METADATA, controller), Reflect.getMetadata(PATH_METADATA, handler))}`,
					public: reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets) === true,
					roles: reflector.getAllAndOverride(Roles, targets),
				});
			}
		}
	}
	return routes.toSorted((a, b) => a.name.localeCompare(b.name));
}

describe('Rotas registradas (e2e)', () => {
	let moduleRef: TestingModule;
	let routes: Route[];

	beforeAll(async () => {
		moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
		routes = registeredRoutes(moduleRef);
	});

	afterAll(async () => {
		await moduleRef.close();
	});

	it('encontra as rotas da aplicação', () => {
		expect(routes.length).toBeGreaterThan(PUBLIC_ROUTES.length);
	});

	it('só as rotas da lista são públicas', () => {
		expect(routes.filter((route) => route.public).map((route) => route.name)).toEqual(
			PUBLIC_ROUTES.toSorted((a, b) => a.localeCompare(b)),
		);
	});

	it('toda rota não pública declara papéis', () => {
		const undeclared = routes.filter((route) => !route.public && !Array.isArray(route.roles));

		expect(undeclared.map((route) => route.name)).toEqual([]);
	});
});
