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

// decision 106 (migration 0064): the timezone check uses a static set; the guess counter replaces the per-answer count
const exactCount = async (sql: postgres.Sql, tree: number) => (await sql<{ n: number }[]>`select count(*)::int as n from core.guesses where tree_id = ${tree} and deleted_at is null`)[0]!.n;
const counterOf = async (sql: postgres.Sql, tree: number) => (await sql<{ n: number }[]>`select guess_count::int as n from core.trees where id = ${tree}`)[0]!.n;
const tierValues = async (sql: postgres.Sql, owner: number) => (await sql<{ value: number }[]>`select value from core.inbox_events where user_id = ${owner} and kind = 'tier_up' order by value`).map((r) => r.value);

describe('0064 timezone check: same rule, no pg_timezone_names read on the hot path', () => {
  it('a real zone is accepted on insert and on change; a made-up zone is refused with AJ_BAD_TIMEZONE', async () => {
    const sql = await migrated('mig_tz_a');
    await sql`insert into core.users(id, first_name, timezone) values (9701, 'T', 'Asia/Tashkent')`;
    await sql`update core.users set timezone = 'Europe/Berlin' where id = 9701`;
    await expect(sql`insert into core.users(id, first_name, timezone) values (9702, 'T', 'Mars/Olympus')`).rejects.toThrow(/AJ_BAD_TIMEZONE/);
    await expect(sql`update core.users set timezone = 'Mars/Olympus' where id = 9701`).rejects.toThrow(/AJ_BAD_TIMEZONE/);
    expect((await sql<{ tz: string }[]>`select timezone as tz from core.users where id = 9701`)[0]!.tz).toBe('Europe/Berlin');
    await sql.end();
  });

  it('a zone missing from the static set is still accepted when the database knows it (fallback after a tzdata upgrade)', async () => {
    const sql = await migrated('mig_tz_b');
    await sql`delete from core.valid_timezones where name = 'Asia/Tashkent'`;
    await sql`insert into core.users(id, first_name, timezone) values (9703, 'T', 'Asia/Tashkent')`;
    await sql.end();
  });
});

describe('0064 guess counter: core.trees.guess_count matches the live count through every path', () => {
  it('answers, soft delete, restore, hard delete of active and of deleted answers keep the counter equal to the count', async () => {
    const sql = await migrated('mig_gc_a');
    await sql`insert into core.users(id, first_name) select x, 'U' from generate_series(9800, 9810) x`;
    const [{ id: tree } = { id: 0 }] = await sql<{ id: number }[]>`insert into core.trees(owner_id, title, topic) values (9800, 'T', 'friends') returning id`;
    const ids: number[] = [];
    for (let g = 9801; g <= 9805; g++) {
      const [r] = await sql<{ id: number }[]>`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree}, ${g}, 'x', 5, '[]') returning id`;
      ids.push(r!.id);
    }
    expect(await counterOf(sql, tree!)).toBe(5);
    await sql`select core.soft_delete('guess', ${String(ids[0])}, 9801)`;
    expect(await counterOf(sql, tree!)).toBe(4);
    expect(await counterOf(sql, tree!)).toBe(await exactCount(sql, tree!));
    await sql`select core.restore_deleted('guess', ${String(ids[0])}, 9801)`;
    expect(await counterOf(sql, tree!)).toBe(5);
    await sql`update core.guesses set deleted_at = now() where id = ${ids[1]!}`;
    await sql`update core.guesses set deleted_at = now() where id = ${ids[1]!}`;   // already deleted: no second decrement
    expect(await counterOf(sql, tree!)).toBe(await exactCount(sql, tree!));
    await sql`delete from core.guesses where id = ${ids[1]!}`;                     // hard delete of a deleted answer: no change
    await sql`delete from core.guesses where id = ${ids[2]!}`;                     // hard delete of an active answer: -1
    expect(await counterOf(sql, tree!)).toBe(3);
    expect(await counterOf(sql, tree!)).toBe(await exactCount(sql, tree!));
    await sql.end();
  });

  it('an answer that is already soft-deleted, updated again, does not change the counter', async () => {
    const sql = await migrated('mig_gc_b');
    await sql`insert into core.users(id, first_name) select x, 'U' from generate_series(9860, 9862) x`;
    const [{ id: tree } = { id: 0 }] = await sql<{ id: number }[]>`insert into core.trees(owner_id, title, topic) values (9860, 'T', 'friends') returning id`;
    const [{ id: g } = { id: 0 }] = await sql<{ id: number }[]>`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree!}, 9861, 'x', 5, '[]') returning id`;
    await sql`update core.guesses set deleted_at = now() where id = ${g!}`;
    await sql`update core.guesses set deleted_at = now() + interval '1 minute' where id = ${g!}`;
    expect(await counterOf(sql, tree!)).toBe(0);
    await sql.end();
  });
});

describe('0064 tier_up: friend_guessed per answer, tier_up exactly at the 15th and 25th answer, not for the owner', () => {
  it('the 15th answer opens 25 places, the 25th opens 40, once each; a self answer tells nobody', async () => {
    const sql = await migrated('mig_gc_c');
    await sql`insert into core.users(id, first_name) values (9820, 'Owner')`;
    await sql`insert into core.users(id, first_name) select x, 'U' from generate_series(9821, 9850) x`;
    const [{ id: tree } = { id: 0 }] = await sql<{ id: number }[]>`insert into core.trees(owner_id, title, topic) values (9820, 'T', 'friends') returning id`;
    await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree!}, 9820, 'me', 5, '[]')`;
    expect(await tierValues(sql, 9820)).toEqual([]);
    // the owner's own answer counts toward the places (as before) but tells nobody: total = 1 + friends
    for (let g = 9821; g <= 9833; g++) await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree!}, ${g}, 'x', 5, '[]')`;
    expect(await tierValues(sql, 9820)).toEqual([]);                             // total 14
    await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree!}, 9834, 'x', 5, '[]')`;
    expect(await tierValues(sql, 9820)).toEqual([25]);                           // total 15
    for (let g = 9835; g <= 9843; g++) await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree!}, ${g}, 'x', 5, '[]')`;
    expect(await tierValues(sql, 9820)).toEqual([25]);                           // total 24
    await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${tree!}, 9844, 'x', 5, '[]')`;
    expect(await tierValues(sql, 9820)).toEqual([25, 40]);                       // total 25
    const friends = (await sql<{ n: number }[]>`select count(*)::int as n from core.inbox_events where user_id = 9820 and kind = 'friend_guessed'`)[0]!.n;
    expect(friends).toBe(24);
    expect(await counterOf(sql, tree!)).toBe(await exactCount(sql, tree!));
    await sql.end();
  });
});
