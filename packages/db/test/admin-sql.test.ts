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

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v10_admin_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// tests/v10_admin_test.sql is the same file run-sql-tests.sh applies on the dev host; here it also runs on embedded PostgreSQL.
describe('0026 admin (finance role, confirmations, view log, broadcasts, windows)', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_admin');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  it('the SQL test file bites: without the single-use rule of confirmations it fails', async () => {
    const sql = await migrated('mig_admin_neg');
    await sql.unsafe('create or replace function core.admin_consume_pending(p_token uuid, p_actor bigint) returns table(action text, params jsonb, reason text) language sql as $$ select p.action, p.params, p.reason from core.admin_pending p where p.token = p_token and p.actor_id = p_actor $$');
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
