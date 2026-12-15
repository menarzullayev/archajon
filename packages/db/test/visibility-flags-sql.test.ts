import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

const base = inject('migrateUrl');
const admin = postgres(base, { max: 2, onnotice: () => {} });
afterAll(async () => { await admin.end(); });

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v12_visibility_marathon_flags_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// tests/v12_visibility_marathon_flags_test.sql is the same file run-sql-tests.sh applies on the dev host; here it runs on embedded PostgreSQL.
describe('0028 visibility + marathon flags', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_visibility_flags');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  // each loosened rule is one thing the file must notice
  it.each([
    ['the board lists every tree again', `create or replace function core.refresh_leaderboard() returns table(scope_name text, n_rows bigint) language sql as $$ select 'x'::text, 0::bigint $$; insert into core.leaderboard_cache(scope, scope_value, rank, tree_id, owner_id, guess_count) select 'day', '', 1, id, owner_id, 1 from core.trees`],
    ['the flag pass does nothing', `create or replace function core.flag_marathon(p_marathon bigint) returns integer language sql as $$ select 0 $$`],
    ['the closer no longer flags', `create or replace function core.flag_marathon(p_marathon bigint) returns integer language sql as $$ select 0 $$; delete from core.marathon_flags`],
  ])('the SQL test file bites: %s', async (_why, ddl) => {
    const sql = await migrated(`mig_visibility_flags_neg${ddl.length}`);
    await sql.unsafe(ddl);
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
