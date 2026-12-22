import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

// Migration files marked `-- migrate: no-transaction` run outside a transaction (CREATE INDEX CONCURRENTLY needs that) and are recorded like any other.
const base = inject('migrateUrl');
const admin = postgres(base.replace(/\/archajon$/, '/postgres'), { max: 1, onnotice: () => {} });
afterAll(async () => { await admin.end(); });

async function fresh(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  return postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
}
const dirWith = (files: Record<string, string>) => {
  const d = mkdtempSync(join(tmpdir(), 'mig-nt-'));
  for (const [n, body] of Object.entries(files)) writeFileSync(join(d, n), body);
  return d;
};

describe('no-transaction migrations', () => {
  it('a marked file runs its statements outside a transaction, creates the index concurrently, and is recorded', async () => {
    const sql = await fresh('mig_nt_ok');
    try {
      await migrate(sql, dirWith({
        '0001_base.sql': 'create table t (a int, b int);',
        '0002_idx.sql': '-- migrate: no-transaction\ndrop index concurrently if exists t_a_idx;\ncreate index concurrently if not exists t_a_idx on t (a);',
      }));
      const [idx] = await sql<{ indisvalid: boolean }[]>`select i.indisvalid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 't_a_idx'`;
      expect(idx?.indisvalid).toBe(true);
      const rec = await sql<{ version: string }[]>`select version from public.schema_migrations order by version`;
      expect(rec.map((r) => r.version)).toEqual(['0001_base', '0002_idx']);
    } finally { await sql.end(); }
  });
  it('a failing statement is not recorded, and the next run drops the invalid index and builds it again', async () => {
    const sql = await fresh('mig_nt_retry');
    try {
      await migrate(sql, dirWith({ '0001_base.sql': 'create table t (a int, b int);' }));
      const bad = dirWith({ '0002_idx.sql': '-- migrate: no-transaction\ncreate index concurrently t_b_idx on t (nope);' });
      await expect(migrate(sql, bad)).rejects.toThrow();
      const rec = await sql<{ version: string }[]>`select version from public.schema_migrations where version = '0002_idx'`;
      expect(rec).toHaveLength(0);
      const fixed = dirWith({ '0001_base.sql': 'create table t (a int, b int);', '0002_idx.sql': '-- migrate: no-transaction\ndrop index concurrently if exists t_b_idx;\ncreate index concurrently if not exists t_b_idx on t (b);' });
      await migrate(sql, fixed);
      const [idx] = await sql<{ indisvalid: boolean }[]>`select i.indisvalid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = 't_b_idx'`;
      expect(idx?.indisvalid).toBe(true);
    } finally { await sql.end(); }
  });
});
