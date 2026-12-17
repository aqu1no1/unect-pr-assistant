import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'src', 'database', 'migrations');
const NAME_PATTERN = /^(Create|Add|Alter|Drop|Rename|Backfill)[A-Z][A-Za-z0-9]*$/;

const name = process.argv[2];

if (name === undefined || !NAME_PATTERN.test(name)) {
	process.stderr.write(
		'Uso: pnpm migration:create <Nome>\n' +
			'O nome é verbo + alvo em PascalCase, com verbo Create, Add, Alter, Drop, Rename ou Backfill.\n' +
			'Exemplo: pnpm migration:create AddArchivedAtToProjects\n',
	);
	process.exit(1);
}

const timestamp = Date.now();
const file = join(MIGRATIONS_DIR, `${timestamp}-${name}.ts`);

if (existsSync(file)) {
	process.stderr.write(`Já existe ${file}\n`);
	process.exit(1);
}

const template = `import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ${name}${timestamp} implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {}

	public async down(queryRunner: QueryRunner): Promise<void> {}
}
`;

mkdirSync(MIGRATIONS_DIR, { recursive: true });
writeFileSync(file, template);
process.stdout.write(`Migration criada: ${file}\n`);
