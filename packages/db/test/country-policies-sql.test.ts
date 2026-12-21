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

// B4 item 4 (migration 0073): country modes, age rules and feature switches
async function world(sql: postgres.Sql) {
  await sql`insert into core.countries(code, name_en) values ('QA', 'A'), ('QB', 'B'), ('QC', 'C') on conflict do nothing`;
  await sql`insert into core.age_rules(country_code, min_age, purchase_min_age, parental_consent_below) values ('QB', 14, 18, 16) on conflict do nothing`;
  await sql`insert into core.country_policies(country_code, mode) values ('QA', 'allowed'), ('QB', 'limited'), ('QC', 'blocked') on conflict do nothing`;
  await sql`insert into core.users(id, first_name, country_code, country_source, age_band, age_confirmed_at) values (9400, 'a', 'QA', 'self', '16_17', now()), (9401, 'b', 'QB', 'self', '16_17', now()), (9402, 'c', 'QC', 'self', '18plus', now()), (9403, 'd', null, null, null, null)`;
}
const allowed = (sql: postgres.Sql, u: number, f: string) => sql<{ ok: boolean }[]>`select core.feature_allowed(${u}, ${f}) as ok`.then((r) => r[0]!.ok);

describe('0073 country policies', () => {
  it('a limited country keeps answering but loses new trees and gifts; a blocked country loses everything', async () => {
    const sql = await migrated('mig_pol_a');
    await world(sql);
    expect(await allowed(sql, 9400, 'create_tree')).toBe(true);
    expect(await allowed(sql, 9401, 'answer')).toBe(true);
    expect(await allowed(sql, 9401, 'create_tree')).toBe(false);
    expect(await allowed(sql, 9401, 'gifts')).toBe(false);
    for (const f of ['create_tree', 'answer', 'gifts']) expect(await allowed(sql, 9402, f)).toBe(false);
    await sql.end();
  });

  it('the age rule of the country decides who may buy: 16–17 may buy in QA (16) but not in QB (18)', async () => {
    const sql = await migrated('mig_pol_b');
    await world(sql);
    expect(await allowed(sql, 9400, 'gifts')).toBe(true);
    expect(await allowed(sql, 9401, 'gifts')).toBe(false);
    await sql.end();
  });

  it('an undeclared age does not buy, and an unknown country uses the default rule (negative cases)', async () => {
    const sql = await migrated('mig_pol_c');
    await world(sql);
    expect(await allowed(sql, 9403, 'gifts')).toBe(false);
    expect(await allowed(sql, 9403, 'create_tree')).toBe(true);
    const [r] = await sql<{ min_age: number; purchase_min_age: number; mode: string }[]>`select min_age, purchase_min_age, mode from core.country_rule(null)`;
    expect([r!.min_age, r!.purchase_min_age, r!.mode]).toEqual([13, 16, 'allowed']);
    await sql.end();
  });

  it('a feature switched to false in a country is off for everyone there; the switches must be an object', async () => {
    const sql = await migrated('mig_pol_d');
    await world(sql);
    await sql`update core.country_policies set features = '{"answer": false}' where country_code = 'QA'`;
    expect(await allowed(sql, 9400, 'answer')).toBe(false);
    expect(await allowed(sql, 9400, 'create_tree')).toBe(true);
    await expect(sql`update core.country_policies set features = '[]' where country_code = 'QA'`).rejects.toThrow(/check/);
    await sql.end();
  });

  it('the seed fills all three modes and people in each', async () => {
    const sql = await migrated('mig_pol_e');
    await sql.unsafe(readFileSync(resolve(import.meta.dirname, '../seeds/0073_country_policies.sql'), 'utf8'));
    const modes = (await sql<{ mode: string }[]>`select distinct mode from core.country_policies order by mode`).map((r) => r.mode);
    expect(modes).toEqual(['allowed', 'blocked', 'limited']);
    const n = (await sql<{ n: number }[]>`select count(distinct country_code)::int as n from core.users where id between 9000500000001 and 9000500000006`)[0]!.n;
    expect(n).toBe(3);
    await sql.end();
  });
});
