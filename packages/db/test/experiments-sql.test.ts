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

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

// B4 item 3 (migration 0072): sticky A/B variants by hash
const variant = (sql: postgres.Sql, key: string, user: number) =>
  sql<{ v: string | null }[]>`select core.experiment_variant(${key}, ${user}) as v`.then((r) => r[0]!.v);

describe('0072 experiments: one variant per person, sticky, only while active', () => {
  it('an active experiment gives every person one of its variants, the same one every time', async () => {
    const sql = await migrated('mig_exp_a');
    await sql`insert into core.users(id, first_name) select x, 'U' from generate_series(9300, 9399) x`;
    const first = await variant(sql, 'home_share_label', 9300);
    expect(['share', 'short']).toContain(first);
    expect(await variant(sql, 'home_share_label', 9300)).toBe(first);
    expect((await sql`select count(*)::int as n from core.experiment_assignments where user_id = 9300 and experiment = 'home_share_label'`)[0]!.n).toBe(1);
    await sql.end();
  });

  it('a hundred people land in both variants (the split is not stuck on one side)', async () => {
    const sql = await migrated('mig_exp_b');
    await sql`insert into core.users(id, first_name) select x, 'U' from generate_series(9300, 9399) x`;
    const seen = new Set<string | null>();
    for (let u = 9300; u < 9400; u++) seen.add(await variant(sql, 'home_share_label', u));
    expect([...seen].sort()).toEqual(['share', 'short']);
    await sql.end();
  });

  it('an inactive or unknown experiment gives nothing and stores nothing (negative cases)', async () => {
    const sql = await migrated('mig_exp_c');
    await sql`insert into core.users(id, first_name) values (9300, 'U')`;
    await sql`insert into core.experiments(key, variants, active) values ('paused_copy', '["a","b"]', false)`;
    expect(await variant(sql, 'paused_copy', 9300)).toBeNull();
    expect(await variant(sql, 'no_such_experiment', 9300)).toBeNull();
    expect((await sql`select count(*)::int as n from core.experiment_assignments where user_id = 9300`)[0]!.n).toBe(0);
    await sql.end();
  });

  it('switching an experiment off keeps what people already got; nobody is re-assigned', async () => {
    const sql = await migrated('mig_exp_d');
    await sql`insert into core.users(id, first_name) values (9300, 'U')`;
    const got = await variant(sql, 'home_share_label', 9300);
    await sql`update core.experiments set active = false where key = 'home_share_label'`;
    expect(await variant(sql, 'home_share_label', 9300)).toBeNull();
    await sql`update core.experiments set active = true where key = 'home_share_label'`;
    expect(await variant(sql, 'home_share_label', 9300)).toBe(got);
    await sql.end();
  });

  it('the seed fills both states and every variant of its experiments', async () => {
    const sql = await migrated('mig_exp_e');
    await sql.unsafe(readFileSync(resolve(import.meta.dirname, '../seeds/0072_experiments.sql'), 'utf8'));
    const states = (await sql<{ active: boolean }[]>`select distinct active from core.experiments order by active`).map((r) => r.active);
    expect(states).toEqual([false, true]);
    const vs = (await sql<{ variant: string }[]>`select distinct variant from core.experiment_assignments order by variant`).map((r) => r.variant);
    expect(vs).toEqual(['a', 'b', 'share', 'short']);
    await sql.end();
  });
});
