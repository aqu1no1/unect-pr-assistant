import type { DataSource } from 'typeorm';
import { createTestDataSource, migrationFiles, resetSchema } from './test-database.js';

interface ConstraintRow {
	table: string;
	name: string;
	type: 'p' | 'f' | 'u' | 'c';
}

interface IndexRow {
	table: string;
	name: string;
}

interface ColumnRow {
	table: string;
	column: string;
	type: string;
	length: number | null;
}

const CONSTRAINT_PREFIX = { p: 'PK', f: 'FK', u: 'UQ', c: 'CHK' } as const;
const MAX_VARCHAR_LENGTH = 256;

async function userTables(dataSource: DataSource): Promise<string[]> {
	const rows: { name: string }[] = await dataSource.query(
		`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
	);
	return rows.map((row) => row.name);
}

async function executedMigrations(dataSource: DataSource): Promise<number> {
	const [row]: { count: number }[] = await dataSource.query(`SELECT count(*)::int AS count FROM migrations`);
	return row.count;
}

describe('Migrations (PostgreSQL)', () => {
	let dataSource: DataSource;

	beforeAll(async () => {
		dataSource = await createTestDataSource();
		await resetSchema(dataSource);
	});

	afterAll(async () => {
		await dataSource.destroy();
	});

	it('aplica, desfaz até o fim e aplica de novo sem erro', async () => {
		const total = migrationFiles().length;
		expect(await executedMigrations(dataSource)).toBe(total);

		for (let index = 0; index < total; index++) {
			await dataSource.undoLastMigration({ transaction: 'each' });
		}
		expect(await executedMigrations(dataSource)).toBe(0);
		expect(await userTables(dataSource)).toEqual(['migrations']);

		await dataSource.runMigrations();
		expect(await executedMigrations(dataSource)).toBe(total);
	});

	it('mantém entities e migrations descrevendo o mesmo schema', async () => {
		const pending = await dataSource.driver.createSchemaBuilder().log();

		expect(pending.upQueries.map((query) => query.query)).toEqual([]);
	});

	it('nomeia toda constraint no padrão <PREFIXO>_<tabela>', async () => {
		const rows: ConstraintRow[] = await dataSource.query(`
			SELECT rel.relname AS table, con.conname AS name, con.contype AS type
			FROM pg_constraint con
			JOIN pg_class rel ON rel.oid = con.conrelid
			JOIN pg_namespace ns ON ns.oid = rel.relnamespace
			WHERE ns.nspname = 'public' AND rel.relname <> 'migrations' AND con.contype IN ('p', 'f', 'u', 'c')
		`);

		const invalid = rows.filter(({ table, name, type }) => {
			const prefix = `${CONSTRAINT_PREFIX[type]}_${table}`;
			return type === 'p' ? name !== prefix : !name.startsWith(`${prefix}_`);
		});

		expect(rows.length).toBeGreaterThan(0);
		expect(invalid).toEqual([]);
	});

	it('nomeia todo índice no padrão PK_, UQ_ ou IDX_ seguido da tabela', async () => {
		const rows: IndexRow[] = await dataSource.query(`
			SELECT tablename AS table, indexname AS name
			FROM pg_indexes
			WHERE schemaname = 'public' AND tablename <> 'migrations'
		`);

		const invalid = rows.filter(
			({ table, name }) =>
				name !== `PK_${table}` && !name.startsWith(`UQ_${table}_`) && !name.startsWith(`IDX_${table}_`),
		);

		expect(invalid).toEqual([]);
	});

	it('não tem coluna capaz de guardar payload, diff, código, comentário ou log completo', async () => {
		const rows: ColumnRow[] = await dataSource.query(`
			SELECT table_name AS table, column_name AS column, data_type AS type, character_maximum_length AS length
			FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name <> 'migrations'
		`);

		const freeText = rows.filter(
			({ type, length }) =>
				['text', 'json', 'bytea', 'xml'].includes(type) ||
				(type === 'character varying' && (length === null || length > MAX_VARCHAR_LENGTH)),
		);
		const jsonb = rows.filter(({ type }) => type === 'jsonb').map(({ table, column }) => `${table}.${column}`);

		expect(freeText).toEqual([]);
		expect(jsonb).toEqual(['audit_logs.metadata']);
	});
});
