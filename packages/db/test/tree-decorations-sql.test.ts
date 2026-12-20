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

// B4 item 1 (migration 0065): ornament placement, tree views and the tree activity feed
const COLORS = ['#e53935', '#d81b60', '#8e24aa', '#1e88e5', '#00897b', '#43a047', '#fdd835', '#ff7043'];

async function world(sql: postgres.Sql) {
  await sql`insert into core.users(id, first_name) select x, 'U' from generate_series(9100, 9110) x`;
  const [{ id: tree } = { id: '' }] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (9100, 'T', 'friends') returning id`;
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree}, 9101, 'a', 5, '[]'), (${tree}, 9102, 'b', 5, '[]')`;
  return tree;
}
const place = (sql: postgres.Sql, tree: string, user: number, slot: number, branch = 0, color = COLORS[0]!) =>
  sql<{ r: string }[]>`select core.place_ornament(${tree}::uuid, ${user}, ${slot}, ${branch}, ${color}) as r`.then((x) => x[0]!.r);

describe('0065 ornaments: one per answer, on a free slot, palette colours only', () => {
  it('a guesser hangs one ornament; a second one, a taken slot, a stranger and a missing tree are refused with a reason', async () => {
    const sql = await migrated('mig_deco_a');
    const tree = await world(sql);
    expect(await place(sql, tree, 9101, 3, 5, COLORS[2])).toBe('ok');
    expect(await place(sql, tree, 9101, 4)).toBe('ALREADY_PLACED');
    expect(await place(sql, tree, 9102, 3)).toBe('SLOT_TAKEN');
    expect(await place(sql, tree, 9103, 7)).toBe('NOT_GUESSED');
    expect(await place(sql, tree, 9100, 7)).toBe('NOT_GUESSED');   // the owner did not answer their own tree
    expect(await place(sql, '00000000-0000-4000-8000-000000000000', 9101, 7)).toBe('NO_TREE');
    const [row] = await sql<{ slot: number; branch: number; color: string }[]>`select slot, branch, color from core.tree_ornaments where tree_id = ${tree}`;
    expect(row).toEqual({ slot: 3, branch: 5, color: COLORS[2] });
    await sql.end();
  });

  it('the database refuses a colour outside the palette, a branch past 11 and a slot past 199', async () => {
    const sql = await migrated('mig_deco_b');
    const tree = await world(sql);
    await expect(sql`insert into core.tree_ornaments(tree_id, guess_id, slot, branch, color) select ${tree}, id, 1, 0, '#000000' from core.guesses where guesser_id = 9101`).rejects.toThrow(/tree_ornaments_palette_ck/);
    await expect(sql`insert into core.tree_ornaments(tree_id, guess_id, slot, branch, color) select ${tree}, id, 1, 12, ${COLORS[0]!} from core.guesses where guesser_id = 9101`).rejects.toThrow(/check/);
    await expect(sql`insert into core.tree_ornaments(tree_id, guess_id, slot, branch, color) select ${tree}, id, 200, 0, ${COLORS[0]!} from core.guesses where guesser_id = 9101`).rejects.toThrow(/check/);
    await sql.end();
  });

  it('taking the ornament down frees the slot; the answer itself stays', async () => {
    const sql = await migrated('mig_deco_c');
    const tree = await world(sql);
    expect(await place(sql, tree, 9101, 9)).toBe('ok');
    expect((await sql<{ removed: boolean }[]>`select core.remove_ornament(${tree}::uuid, 9101) as removed`)[0]!.removed).toBe(true);
    expect((await sql<{ removed: boolean }[]>`select core.remove_ornament(${tree}::uuid, 9101) as removed`)[0]!.removed).toBe(false);
    expect(await place(sql, tree, 9102, 9)).toBe('ok');   // the freed slot is free again
    expect((await sql<{ n: number }[]>`select count(*)::int as n from core.guesses where tree_id = ${tree} and deleted_at is null`)[0]!.n).toBe(2);
    await sql.end();
  });

  it('an ornament of a soft-deleted answer is not placed anymore (the placement follows the live answer)', async () => {
    const sql = await migrated('mig_deco_d');
    const tree = await world(sql);
    expect(await place(sql, tree, 9101, 1)).toBe('ok');
    await sql`select core.soft_delete('guess', (select id::text from core.guesses where tree_id = ${tree} and guesser_id = 9101), 9101)`;
    expect(await place(sql, tree, 9101, 2)).toBe('NOT_GUESSED');
    await sql.end();
  });
});

describe('0065 tree stats and activity feed', () => {
  it('views by others count; answers write a guess event and a level_up event when the level moves', async () => {
    const sql = await migrated('mig_deco_e');
    const tree = await world(sql);
    await sql`select core.tree_record_view(${tree}::uuid)`;
    await sql`select core.tree_record_view(${tree}::uuid)`;
    await sql`select core.tree_record_guess(${tree}::uuid, 9101, 7, 'plain', 'silver', 15)`;
    const [st] = await sql<{ views: string; guesses_count: number }[]>`select views, guesses_count from core.tree_stats where tree_id = ${tree}`;
    expect(Number(st!.views)).toBe(2);
    expect(st!.guesses_count).toBe(15);
    const kinds = (await sql<{ kind: string; payload: unknown }[]>`select kind, payload from core.tree_events where tree_id = ${tree} order by id`).map((r) => r.kind);
    expect(kinds).toEqual(['guess', 'level_up']);
    await sql`select core.tree_record_guess(${tree}::uuid, 9102, 4, 'silver', 'silver', 16)`;
    const after = (await sql<{ kind: string }[]>`select kind from core.tree_events where tree_id = ${tree} order by id`).map((r) => r.kind);
    expect(after).toEqual(['guess', 'level_up', 'guess']);   // same level: no level_up
    await sql.end();
  });

  it('a placement writes an ornament event', async () => {
    const sql = await migrated('mig_deco_f');
    const tree = await world(sql);
    expect(await place(sql, tree, 9101, 5, 2, COLORS[6])).toBe('ok');
    const [ev] = await sql<{ kind: string; payload: { slot: number; branch: number; color: string } }[]>`select kind, payload from core.tree_events where tree_id = ${tree} and kind = 'ornament'`;
    expect(ev!.payload).toEqual({ slot: 5, branch: 2, color: COLORS[6] });
    await sql.end();
  });
});

describe('0065 seed: every activity kind and every palette colour appears', () => {
  it('the synthetic seed fills the feed with all five kinds and the placements with all eight colours', async () => {
    const sql = await migrated('mig_deco_g');
    await sql.unsafe(readFileSync(resolve(import.meta.dirname, '../seeds/0065_tree_decorations.sql'), 'utf8'));
    const kinds = (await sql<{ kind: string }[]>`select distinct kind from core.tree_events`).map((r) => r.kind).sort();
    expect(kinds).toEqual(['guess', 'joined', 'letter', 'level_up', 'ornament']);
    const colors = (await sql<{ color: string }[]>`select distinct color from core.tree_ornaments`).map((r) => r.color).sort();
    expect(colors).toEqual([...COLORS].sort());
    const stats = (await sql<{ n: number }[]>`select count(*)::int as n from core.tree_stats`)[0]!.n;
    expect(stats).toBeGreaterThan(0);
    await sql.end();
  });
});
