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

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v13_achievements_sources_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// tests/v12_erase_jobs_test.sql is the same file run-sql-tests.sh applies on the dev host; here it also runs on embedded PostgreSQL.
describe('0031 achievements by name (FLOWS-1) and 0032 source tracking', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_ach_src');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  // each rule that was loosened is one thing the file must notice
  it.each([
    ['grant_achievement accepts any code', "create or replace function core.grant_achievement(p_user bigint, p_code text) returns boolean language plpgsql as $$ begin insert into core.user_achievements(user_id, code) select u.id, p_code from core.users u where u.id = p_user and u.deleted_at is null on conflict do nothing; return found; end $$"],
    ['a refund is never marked', "create or replace function core.refund_source_purchase(p_charge text) returns boolean language sql as $$ select false $$"],
    ['a later start overwrites the source', "create or replace function core.record_source(p_user bigint, p_source text) returns boolean language plpgsql as $$ begin insert into core.user_sources(user_id, source) values (p_user, p_source) on conflict (user_id) do update set source = excluded.source; return true; end $$"],
    ['deleting an account keeps its source', 'drop trigger users_erase_source on core.users'],
  ])('the SQL test file bites: %s', async (_why, ddl) => {
    const sql = await migrated(`mig_ach_src_neg${ddl.length}`);
    await sql.unsafe(ddl);
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
