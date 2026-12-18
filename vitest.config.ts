import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: { tsconfigPaths: true },
	test: {
		globals: true,
		root: './',
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.spec.ts', 'src/**/testing/**', 'src/main.ts'],
		},
		projects: [
			{
				extends: true,
				test: {
					name: 'unit',
					include: ['src/**/*.spec.ts'],
				},
			},
			{
				extends: true,
				test: {
					name: 'e2e',
					include: ['test/**/*.e2e-spec.ts'],
					setupFiles: ['test/setup-env.ts'],
				},
			},
			{
				extends: true,
				test: {
					name: 'int',
					include: ['test/**/*.int-spec.ts'],
					setupFiles: ['test/setup-env.ts'],
					globalSetup: ['test/database/global-setup.ts'],
					fileParallelism: false,
					hookTimeout: 30_000,
				},
			},
		],
	},
});
