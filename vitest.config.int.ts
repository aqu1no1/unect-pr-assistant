import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: { tsconfigPaths: true },
	test: {
		globals: true,
		root: './',
		include: ['test/**/*.int-spec.ts'],
		setupFiles: ['test/setup-env.ts'],
		globalSetup: ['test/database/global-setup.ts'],
		fileParallelism: false,
		hookTimeout: 30_000,
	},
});
