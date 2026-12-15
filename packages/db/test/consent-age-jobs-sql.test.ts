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

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v11_consent_age_jobs_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// tests/v11_consent_age_jobs_test.sql is the same file run-sql-tests.sh applies on the dev host; here it also runs on embedded PostgreSQL.
describe('0027 consent + age + job status', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_consent_age_jobs');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  // each loosened privilege is one thing the file must notice
  it.each([
    ['the API role may rewrite the consent log', 'grant update on core.user_consents to archajon_core'],
    ['the API role may read jobs.jobs', 'grant select on jobs.jobs to archajon_core'],
    ['the API role may not call job_status', 'revoke execute on function jobs.job_status(bigint, uuid) from archajon_core'],
    ['the bot role may call declare_age', 'grant execute on function core.declare_age(bigint, text) to archajon_bot'],
  ])('the SQL test file bites: %s', async (_why, ddl) => {
    const sql = await migrated(`mig_consent_age_jobs_neg${ddl.length}`);
    await sql.unsafe(ddl);
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
