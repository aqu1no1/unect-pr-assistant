import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { setLogContextRunner } from './log-context.js';

@Injectable()
export class LogContextBinder implements OnModuleInit, OnModuleDestroy {
	constructor(private readonly pino: PinoLogger) {}

	onModuleInit(): void {
		setLogContextRunner((bindings, action) => this.pino.runInContext(action, { bindings }));
	}

	onModuleDestroy(): void {
		setLogContextRunner(null);
	}
}
