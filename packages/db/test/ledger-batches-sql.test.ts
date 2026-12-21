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

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// 0083: the balance check runs in batches. A balance that is wrong on an account with no new entries is caught by the full sweep, not by the watermark.
describe('0083 reconciliation in batches', () => {
  it('a corrupted balance is found by the sweep even when no new entries arrived, and a clean ledger reports nothing', async () => {
    const sql = await migrated('mig_recon_batches');
    await sql`insert into ledger.accounts(user_id, balance) values (1, 10), (2, 5)`;
    await sql`insert into ledger.entries(user_id, delta, balance_after, reason, idempotency_key)
              values (1, 10, 10, 'signup_bonus', 'k1'), (2, 5, 5, 'signup_bonus', 'k2')`;
    expect((await sql`select ledger.run_reconciliation() as n`)[0]!.n).toBe(0);
    await sql`update ledger.accounts set balance = 99 where user_id = 1`;   // no new entry: the watermark does not see it
    expect((await sql`select ledger.run_reconciliation() as n`)[0]!.n).toBe(1);
    const found = await sql`select details from ledger.reconciliation_runs where check_name = 'balance_equals_entries' and not ok order by id desc limit 1`;
    expect((found[0]!.details as { mismatches: { user_id: number }[] }).mismatches.map((m) => m.user_id)).toEqual([1]);
    await sql.end();
  }, 120_000);

  it('the watermark starts after existing history, and a new entry is checked by the incremental pass', async () => {
    const sql = await migrated('mig_recon_batches_inc');
    await sql`insert into ledger.accounts(user_id, balance) values (3, 7)`;
    await sql`insert into ledger.entries(user_id, delta, balance_after, reason, idempotency_key) values (3, 7, 7, 'signup_bonus', 'k3')`;
    // the first entry is newer than the watermark set at migration time, so the first run reads it and finds the balance right
    expect((await sql`select ledger.run_reconciliation() as n`)[0]!.n).toBe(0);
    await sql`insert into ledger.entries(user_id, delta, balance_after, reason, idempotency_key) values (3, 1, 8, 'signup_bonus', 'k4')`;   // balance stays 7: a mismatch
    expect((await sql`select ledger.run_reconciliation() as n`)[0]!.n).toBe(1);
    await sql.end();
  }, 120_000);
});
