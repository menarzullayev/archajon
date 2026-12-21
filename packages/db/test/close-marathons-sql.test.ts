import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

// 0085: core.close_marathons settles each day once and keeps the 0090 synthetic rule and the 0102 rule (a friend counts once per person)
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

const TZ = 'Asia/Tashkent';
const REAL_OWNER = 101;
const FRIEND_A = 102;
const FRIEND_B = 103;
const SYN_OWNER = 9_000_000_000_001;

// yesterday (local day of the time zone) at noon: every answer below falls in the day that is closed by the run
async function seed(sql: postgres.Sql) {
  const [yesterday] = await sql<{ d: string }[]>`select ((now() at time zone ${TZ})::date - 1)::text as d`;
  const d = yesterday!.d;
  const at = await sql<{ at: Date }[]>`select ((${d}::date + time '12:00') at time zone ${TZ}) as at`;
  await sql`insert into core.users(id, first_name, region, timezone) values
    (${REAL_OWNER}, 'Real', 'toshkent_sh', ${TZ}), (${FRIEND_A}, 'A', 'toshkent_sh', ${TZ}),
    (${FRIEND_B}, 'B', 'toshkent_sh', ${TZ}), (${SYN_OWNER}, 'Sintetik', 'toshkent_sh', ${TZ})`;
  await sql`insert into core.users(id, first_name, timezone) select 200000 + g, 'g', ${TZ} from generate_series(1, 2000) g`;
  const [real] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility, created_at)
    values (${REAL_OWNER}, 'Real', 'friends', 'link', ${at[0]!.at}) returning id`;
  const [syn] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility, created_at)
    values (${SYN_OWNER}, 'Synthetic', 'friends', 'link', ${at[0]!.at}) returning id`;
  // two real friends answer the real tree once each (guesses_one_per_user: a friend answers a tree once)
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values
    (${real!.id}::uuid, ${FRIEND_A}, 'A', 5, '[]', ${at[0]!.at}), (${real!.id}::uuid, ${FRIEND_B}, 'B', 4, '[]', ${at[0]!.at})`;
  // the owner's second tree (another topic, 0103): friend A answers it an hour later; A counts once for the owner (0102 first answer)
  const [real2] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility, created_at)
    values (${REAL_OWNER}, 'Real 2', 'family', 'link', ${at[0]!.at}) returning id`;
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
    values (${real2!.id}::uuid, ${FRIEND_A}, 'A', 5, '[]', ${at[0]!.at}::timestamptz + interval '1 hour')`;
  // 2000 synthetic friends answer the synthetic tree: none of them may be ranked or paid
  await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
    select ${syn!.id}::uuid, 200000 + g, 'x', 5, '[]', ${at[0]!.at} from generate_series(1, 2000) g`;
  return { real: real!.id, syn: syn!.id };
}

describe('close_marathons settles each day once (0085)', () => {
  it('pays the real person with distinct friends, never the synthetic person, and a second run changes nothing', async () => {
    const sql = await migrated('close_marathons_once');
    try {
      const { real, syn } = await seed(sql);
      const first = await sql`select o_marathon_id, o_winners from core.close_marathons()`;
      expect(first.length).toBeGreaterThan(0);

      // the guesses marathon of yesterday: the real owner ranks first with 2 distinct real friends (A counted once)
      const results = await sql`select r.user_id, r.rank, r.score from core.marathon_results r
                                  join core.marathons m on m.id = r.marathon_id
                                 where m.kind = 'guesses' and m.timezone = ${TZ} order by r.rank`;
      expect({ user_id: Number(results[0]!.user_id), rank: results[0]!.rank, score: results[0]!.score }).toEqual({ user_id: REAL_OWNER, rank: 1, score: 2 });
      // the payout: the owner gets rank 1's reward once, and the friend who answered both trees brings no second payout
      const payouts = await sql`select user_id, reward_points from core.marathon_results r join core.marathons m on m.id = r.marathon_id
                                 where m.kind = 'guesses' and m.timezone = ${TZ} and r.reward_points > 0 order by r.rank`;
      expect(payouts.map((p) => ({ u: Number(p.user_id), p: p.reward_points }))).toEqual([{ u: REAL_OWNER, p: 50 }]);
      expect(results.map((r) => Number(r.user_id))).not.toContain(SYN_OWNER);
      expect(results.map((r) => Number(r.user_id)).filter((id) => id >= 9_000_000_000_000)).toEqual([]);
      expect(String(real)).not.toBe(String(syn));

      // settle once: a second run creates and closes nothing, and a late answer for a closed day does not move the standings
      const second = await sql`select o_marathon_id from core.close_marathons()`;
      expect(second).toEqual([]);
      await sql`insert into core.users(id, first_name, timezone) select 300000 + g, 'late', ${TZ} from generate_series(1, 5) g`;
      await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
        select ${real}::uuid, 300000 + g, 'late', 1, '[]', now() - interval '1 day' from generate_series(1, 5) g`;
      await sql`select core.close_marathons()`;
      const after = await sql`select count(*)::int as n from core.marathon_results r join core.marathons m on m.id = r.marathon_id where m.kind = 'guesses' and m.timezone = ${TZ}`;
      expect(after[0]).toEqual({ n: results.length });
      const [rank1] = await sql`select score from core.marathon_results r join core.marathons m on m.id = r.marathon_id
                                 where m.kind = 'guesses' and m.timezone = ${TZ} and r.rank = 1`;
      expect(rank1).toEqual({ score: 2 });
    } finally {
      await sql.end();
    }
  });
});
