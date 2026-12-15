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

const SQL_FILE = readFileSync(resolve(import.meta.dirname, '../tests/v12_bot_payment_queue_test.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

describe('0029 bot payment queue', () => {
  it('the SQL test file passes on a fresh database', async () => {
    const sql = await migrated('mig_bot_payq');
    await sql.unsafe(SQL_FILE);
    await sql.end();
  }, 120_000);

  // each rule below is one thing the file must notice
  it.each([
    ['enqueue stops deduplicating', 'create or replace function bot.payment_enqueue(p_key text, p_kind text, p_user bigint, p_payload jsonb, p_grace_seconds integer default 60) returns boolean language sql as $f$ select true $f$'],
    ['the cap never fails an item', "create or replace function bot.payment_retry(p_key text, p_error text, p_base_seconds integer, p_cap_seconds integer, p_max_attempts integer) returns text language sql as $f$ update bot.pending_payments set status = 'pending' where key = p_key returning status $f$"],
    ['a pre_checkout row may be pending', 'alter table bot.pending_payments drop constraint pending_payments_check'],
  ])('the SQL test file bites: %s', async (name, breakIt) => {
    const sql = await migrated('mig_bot_payq_neg');
    await sql.unsafe(breakIt);
    await expect(sql.unsafe(SQL_FILE)).rejects.toThrow();
    await sql.end();
  }, 120_000);
});
