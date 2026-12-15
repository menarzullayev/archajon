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

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v12_erase_jobs_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// tests/v12_erase_jobs_test.sql is the same file run-sql-tests.sh applies on the dev host; here it also runs on embedded PostgreSQL.
describe('0030 erase jobs of erased users (FLOWS-3)', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_erase_jobs');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  // each rule that was loosened is one thing the file must notice
  it.each([
    ['the claim ignores the erased list', "create or replace function jobs.claim(p_worker text, p_n integer, p_lock_seconds integer default 600) returns setof jobs.jobs language sql as $$ with c as (select id from jobs.jobs where state = 'queued' and run_after <= now() order by run_after limit p_n for update skip locked) update jobs.jobs j set state = 'running', attempts = j.attempts + 1, locked_by = p_worker, locked_at = now() from c where j.id = c.id returning j.* $$"],
    ['erase_user_files forgets the jobs', 'create or replace function jobs.erase_user_files(p_user bigint) returns integer language sql as $$ select 0 $$'],
    ['the API role may read the erased list', 'grant select on jobs.erased_users to archajon_core'],
  ])('the SQL test file bites: %s', async (_why, ddl) => {
    const sql = await migrated(`mig_erase_jobs_neg${ddl.length}`);
    await sql.unsafe(ddl);
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
