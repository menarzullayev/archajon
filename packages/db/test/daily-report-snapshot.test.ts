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

// the owner's daily report is a snapshot computed by the worker (0088): one row per day, the latest is what the admin reads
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

describe('daily report snapshot (0088)', () => {
  it('no snapshot yet: the admin read gets null; after the refresh it gets the report; a second refresh on the same day replaces it, not adds a row', async () => {
    const sql = await migrated('daily_snap');
    try {
      expect(await sql`select core.daily_report_latest() as r`).toEqual([{ r: null }]);
      await sql`select core.refresh_daily_report()`;
      const first = (await sql`select core.daily_report_latest() as r`)[0]!['r'] as Record<string, unknown>;
      expect(first).toHaveProperty('users');
      await sql`select core.refresh_daily_report()`;
      expect(await sql`select count(*)::int as n from core.daily_report_snapshots`).toEqual([{ n: 1 }]);
    } finally { await sql.end(); }
  });
});
