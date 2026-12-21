import type { DynamicModule, ModuleMetadata, Provider, Type } from '@nestjs/common';
import { ConditionalModule } from '@nestjs/config';
import type { WorkerHost } from '@nestjs/bullmq';
import { queuesEnabled } from './queues-enabled.js';

export type HandlerProvider<T> = { useExisting: Type<T> } | { useClass: Type<T> } | { useValue: T };

export interface WorkerRegistration<T> {
	imports?: ModuleMetadata['imports'];
	handler: HandlerProvider<T>;
}

export interface WorkerDefinition {
	module: Type;
	processor: Type<WorkerHost>;
	handlerToken: symbol;
	imports?: ModuleMetadata['imports'];
}

function handlerProvider<T>(token: symbol, handler: HandlerProvider<T>): Provider {
	if ('useExisting' in handler) {
		return { provide: token, useExisting: handler.useExisting };
	}
	if ('useClass' in handler) {
		return { provide: token, useClass: handler.useClass };
	}
	return { provide: token, useValue: handler.useValue };
}

export function registerWorker<T>(
	definition: WorkerDefinition,
	registration: WorkerRegistration<T>,
): Promise<Required<Pick<DynamicModule, 'exports' | 'imports' | 'module'>>> {
	return ConditionalModule.registerWhen(
		{
			module: definition.module,
			imports: [...(definition.imports ?? []), ...(registration.imports ?? [])],
			providers: [definition.processor, handlerProvider(definition.handlerToken, registration.handler)],
		},
		queuesEnabled,
		{ debug: false },
	);
}
