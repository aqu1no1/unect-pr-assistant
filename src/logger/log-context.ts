export type LogBindings = Record<string, string | number | undefined>;

type LogContextRunner = <T>(bindings: LogBindings, action: () => T) => T;

const runWithoutContext: LogContextRunner = (_bindings, action) => action();

let runner: LogContextRunner = runWithoutContext;

export function setLogContextRunner(next: LogContextRunner | null): void {
	runner = next ?? runWithoutContext;
}

export function runInLogContext<T>(bindings: LogBindings, action: () => T): T {
	return runner(bindings, action);
}
