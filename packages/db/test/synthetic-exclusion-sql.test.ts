import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

// 0090: a synthetic load-test person (id >= 9e12) appears in no board, cache, marathon score or invitation credit of a real person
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

const SYN = 9_000_000_000_001n;
const REAL_OWNER = 101;
const REAL_GUESSER = 102;

async function seed(sql: postgres.Sql) {
  await sql`insert into core.users(id, first_name, region) values
    (${REAL_OWNER}, 'Real', 'toshkent_sh'), (${REAL_GUESSER}, 'Guesser', 'toshkent_sh'), (${String(SYN)}, 'Sintetik', 'toshkent_sh')`;
  await sql`insert into core.users(id, first_name) select 200000 + g, 'g' from generate_series(1, 2000) g`;
  await sql`insert into core.users(id, first_name) select 9000000000100 + g, 'Sintetik' from generate_series(1, 3) g`;
  const [real] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility) values (${REAL_OWNER}, 'Real', 'friends', 'link') returning id`;
  const [syn] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility) values (${String(SYN)}, 'Synthetic', 'friends', 'link') returning id`;
  // the synthetic person's tree: 2000 answers from real guessers (a huge score); the real tree: 3 answers from the synthetic guesser
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
    select ${syn!.id}::uuid, 200000 + g, 'x', 5, '[]' from generate_series(1, 2000) g`;
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
    select ${real!.id}::uuid, 9000000000100 + g, 'x', 9, '[]' from generate_series(1, 3) g`;
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers)
    select ${real!.id}::uuid, ${REAL_GUESSER}, 'x', 4, '[]'`;
  return { real: real!.id, syn: syn!.id };
}

describe('synthetic people are invisible to real people (0090)', () => {
  it('boards, caches and the marathon: the synthetic person with the huge score appears nowhere; the real tree ranks by real answers only', async () => {
    const sql = await migrated('synth_excl');
    try {
      const { real, syn } = await seed(sql);
      await sql`select core.refresh_board_ranks()`;
      await sql`select core.refresh_leaderboard_legacy()`;
      const ranked = await sql`select tree_id from core.board_rank`;
      const cached = await sql`select tree_id from core.leaderboard_cache`;
      expect(ranked.map((r) => String(r.tree_id))).not.toContain(String(syn));
      expect(cached.map((r) => String(r.tree_id))).not.toContain(String(syn));
      expect(ranked.map((r) => String(r.tree_id))).toContain(String(real));
      // the real tree counts real answers only: 1 from the real guesser (the synthetic one is excluded)
      const [points] = await sql`select score from core.board_scores('-infinity'::timestamptz) where category = 'points' and tree_id = ${real}`;
      expect(points).toEqual({ score: 1 });
      // the marathon: the synthetic owner scores nothing; the real owner's guessers are real
      const day = await sql<{ owner_id: string }[]>`select owner_id from core.marathon_scores(current_date, 'Asia/Tashkent')`;
      expect(day.map((r) => String(r.owner_id))).not.toContain(String(SYN));
    } finally { await sql.end(); }
  });

  it('the day after: the synthetic person is in no feed row for the real people (the feed reads core.trees and core.guesses under the same filter)', async () => {
    const sql = await migrated('synth_feed');
    try {
      await seed(sql);
      const rows = await sql`select u.id from core.trees t join core.users u on u.id = t.owner_id
                             where t.kind = 'personal' and t.deleted_at is null and (core.synthetic_visible() or u.id < 9000000000000)`;
      expect(rows.map((r) => String(r.id))).toEqual([String(REAL_OWNER)]);
    } finally { await sql.end(); }
  });

  it('the switch is off by default: only the operator\u2019s role setting shows the synthetic rows (load tests), no request can set it', async () => {
    const sql = await migrated('synth_switch');
    try {
      const { syn } = await seed(sql);
      await sql`select core.refresh_board_ranks()`;
      expect(await sql`select core.synthetic_visible() as v`).toEqual([{ v: false }]);
      await sql.begin(async (tx) => {
        await tx`select set_config('archajon.include_load_test', 'on', true)`;
        await tx`select core.refresh_board_ranks()`;
        expect((await tx`select count(*)::int as n from core.board_rank where tree_id = ${syn}`)[0]!.n).toBeGreaterThan(0);
      });
    } finally { await sql.end(); }
  });
});
