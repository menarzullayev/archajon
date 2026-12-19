import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ACTION_PACKS, CARD_ALL_ITEM, CARD_DESIGNS, CARD_DESIGN_STARS, PRICES_VERSION, POINT_PACKS, POINT_COSTS, PRO_POINTS, PRO_SUBSCRIPTION, designItem, LETTER_UNLOCK_STARS, LOOK_PAID_ITEM_IDS, LOOK_PRICES, lookProductPrice } from '@archajon/shared';
import { ChecksumMismatch, migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

const REAL = resolve(import.meta.dirname, '../migrations');
const base = inject('migrateUrl');
const admin = postgres(base, { max: 2, onnotice: () => {} });
const fresh = async (name: string) => {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  return postgres(base.replace(/\/archajon$/, `/${name}`), { max: 4, onnotice: () => {} });
};
const tmpDir = (files: Record<string, string>) => {
  const d = mkdtempSync(join(tmpdir(), 'mig-'));
  for (const [n, c] of Object.entries(files)) writeFileSync(join(d, n), c);
  return d;
};
afterAll(async () => { await admin.end(); });

describe('migrator', () => {
  it('applies every real migration in order, then a second run is a no-op', async () => {
    const sql = await fresh('mig_real');
    const first = await migrate(sql, REAL);
    const all = readdirSync(REAL).filter((f) => f.endsWith('.sql')).map((f) => f.replace(/\.sql$/, '')).sort();
    expect(first.applied).toEqual(all);
    const second = await migrate(sql, REAL);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(all);
    expect((await sql`select count(*)::int as n from public.schema_migrations`)[0]!.n).toBe(all.length);
    await sql.end();
  });

  it('rejects a changed, already-applied migration (negative)', async () => {
    const sql = await fresh('mig_checksum');
    const d = tmpDir({ '0001_a.sql': 'create table t1(id int);' });
    await migrate(sql, d);
    writeFileSync(join(d, '0001_a.sql'), 'create table t1(id int, extra int);');
    await expect(migrate(sql, d)).rejects.toBeInstanceOf(ChecksumMismatch);
    await sql.end();
    rmSync(d, { recursive: true, force: true });
  });

  it('a failing migration rolls back fully and is not journaled; later files do not run (negative)', async () => {
    const sql = await fresh('mig_fail');
    const d = tmpDir({
      '0001_ok.sql': 'create table ok1(id int);',
      '0002_bad.sql': 'create table half(id int); select 1/0;',
      '0003_never.sql': 'create table never(id int);',
    });
    await expect(migrate(sql, d)).rejects.toThrow();
    const t = await sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`;
    expect(t.map((r) => r.table_name)).toEqual(['ok1', 'schema_migrations']);
    expect((await sql`select version from public.schema_migrations`).map((r) => r.version)).toEqual(['0001_ok']);
    await sql.end();
    rmSync(d, { recursive: true, force: true });
  });

  it('three concurrent runners apply each migration exactly once', async () => {
    const sql = await fresh('mig_race');
    const d = tmpDir({ '0001_a.sql': 'create table r1(id int);', '0002_b.sql': 'create table r2(id int);' });
    const results = await Promise.allSettled([migrate(sql, d), migrate(sql, d), migrate(sql, d)]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const appliedTotal = results.flatMap((r) => (r.status === 'fulfilled' ? r.value.applied : []));
    expect(appliedTotal.sort()).toEqual(['0001_a', '0002_b']);
    await sql.end();
    rmSync(d, { recursive: true, force: true });
  });

  it('ignores files that do not match NNNN_name.sql', async () => {
    const sql = await fresh('mig_names');
    const d = tmpDir({ '0001_a.sql': 'create table n1(id int);', 'notes.sql': 'drop table n1;', 'README.md': 'x', '12_bad.sql': 'select 1/0;' });
    expect((await migrate(sql, d)).applied).toEqual(['0001_a']);
    await sql.end();
    rmSync(d, { recursive: true, force: true });
  });
});

describe('price catalogue seed stays in sync with packages/shared (ARCHA.12.1)', () => {
  const sqlText = readdirSync(REAL).filter((f) => /^(0008|0011|0016|0039|0040|0041|0042|0043|0044|0045|0052)_/.test(f)).map((f) => readFileSync(join(REAL, f), 'utf8')).join('\n');
  const seedRows = [...sqlText.matchAll(/\('([a-z0-9_]+)',\s*'(points_pack|point_cost|subscription|design_unlock|letter_unlock|look)',\s*(null|\d+),\s*(null|\d+),/g)]
    .map((m) => ({ id: m[1]!, kind: m[2]!, points: m[3] === 'null' ? null : Number(m[3]), stars: m[4] === 'null' ? null : Number(m[4]) }));

  it('every pack matches', () => {
    for (const p of POINT_PACKS) {
      expect(seedRows.find((r) => r.id === p.id), p.id).toMatchObject({ kind: 'points_pack', points: p.points, stars: p.stars });
    }
  });
  it('every point cost matches (ids use the snake_case keys)', () => {
    for (const [k, v] of Object.entries(POINT_COSTS)) {
      expect(seedRows.find((r) => r.id === k), k).toMatchObject({ kind: 'point_cost', points: v, stars: null });
    }
  });
  it('Pro price matches and nothing extra is seeded', () => {
    expect(seedRows.find((r) => r.id === PRO_SUBSCRIPTION.id)).toMatchObject({ kind: 'subscription', stars: PRO_SUBSCRIPTION.stars });
    // ARCHA.62 B3: Pro for points is a catalogue row of its own (30 days for 60 points)
    expect(seedRows.find((r) => r.id === PRO_POINTS.id)).toMatchObject({ kind: 'point_cost', points: PRO_POINTS.points, stars: null });
    // + the two single designs of 0040 (closed by 0043) + the one pack that replaced them (ARCHA.64)
    expect(seedRows.length).toBe(POINT_PACKS.length + Object.keys(POINT_COSTS).length + 2 + 2 + 1 + ACTION_PACKS.length + Object.keys(LETTER_UNLOCK_STARS).length + LOOK_PAID_ITEM_IDS.length);
  });
  it('every premium card design is opened by ONE pack that costs CARD_DESIGN_STARS; the single designs of 0040 are closed by 0043; the free ones are not for sale (ARCHA.64)', () => {
    expect(seedRows.find((r) => r.id === CARD_ALL_ITEM)).toMatchObject({ kind: 'design_unlock', points: null, stars: CARD_DESIGN_STARS });
    const m42 = readFileSync(join(REAL, readdirSync(REAL).find((f) => f.startsWith('0043_'))!), 'utf8');
    expect(m42).toMatch(/update ledger\.price_catalog set valid_to = now\(\) where item_id in \('card_design_gold', 'card_design_atlas'\)/);
    for (const d of CARD_DESIGNS) if (!d.premium) expect(seedRows.find((r) => r.id === designItem(d.id)), d.id).toBeUndefined();
  });
  it('the Stars prices of opening letters early match (one letter, the whole box)', () => {
    expect(seedRows.find((r) => r.id === 'letter_unlock_stars')).toMatchObject({ kind: 'letter_unlock', points: null, stars: LETTER_UNLOCK_STARS.one });
    expect(seedRows.find((r) => r.id === 'letters_unlock_all_stars')).toMatchObject({ kind: 'letter_unlock', points: null, stars: LETTER_UNLOCK_STARS.all });
  });
  it('the small action packs (ARCHA.64) are points packs of the catalogue with the same price as in the code', () => {
    for (const p of ACTION_PACKS) expect(seedRows.find((r) => r.id === p.id), p.id).toMatchObject({ kind: 'points_pack', points: p.points, stars: p.stars });
    expect(ACTION_PACKS.find((p) => p.id === 'card_video_pack')!.points).toBe(POINT_COSTS.card_video);   // the Stars buy exactly one full animation
    expect(ACTION_PACKS.find((p) => p.id === 'ai_portrait_pack')!.points).toBe(POINT_COSTS.ai_image);   // and exactly one AI portrait
  });
  it('every paid look and the look_all bundle match the shared look prices; free looks are not for sale (0052)', () => {
    expect(LOOK_PRICES).toEqual({ regular: { stars: 25, points: 6 }, rare: { stars: 50, points: 12 }, all: { stars: 149, points: 36 } });
    for (const id of LOOK_PAID_ITEM_IDS) {
      const p = lookProductPrice(id)!;
      expect(seedRows.find((r) => r.id === id), id).toMatchObject({ kind: 'look', points: p.points, stars: p.stars });
    }
    expect(seedRows.find((r) => r.id === 'look_theme_night')).toBeUndefined();
    expect(seedRows.find((r) => r.id === 'look_all')).toMatchObject({ kind: 'look', points: LOOK_PRICES.all.points, stars: LOOK_PRICES.all.stars });
  });
  it('is bound to the price version it was written for', () => {
    expect(PRICES_VERSION).toBe('2026-12-20.1');
  });
});
