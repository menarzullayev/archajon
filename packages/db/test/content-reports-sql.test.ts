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

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v8_content_reports_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// tests/v8_content_reports_test.sql is the same file run-sql-tests.sh applies on the dev host; here it also runs on embedded PostgreSQL.
describe('0024 content_reports', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_content_reports');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  it('the SQL test file bites: without the one-open unique index it fails', async () => {
    const sql = await migrated('mig_content_reports_neg');
    await sql.unsafe('drop index core.content_reports_one_open');
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);

  it('the SQL test file bites: without the target-shape check a job report without a job id is accepted', async () => {
    const sql = await migrated('mig_content_reports_shape');
    await sql.unsafe('alter table core.content_reports drop constraint content_reports_target_shape');
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
