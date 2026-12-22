import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

// 0105: core.close_marathons works in units (day, zone, kind): an empty unit is not recomputed within 10 minutes, and a late answer
// counts once its unit is older than that (the existing rule for days with no marathon row)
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
const PARIS = 'Europe/Paris';
const OWNER = 101;
const FRIEND_A = 102;
const FRIEND_B = 103;
const PARIS_OWNER = 104;
const PARIS_FRIEND = 105;

async function yesterdayNoon(sql: postgres.Sql, tz: string) {
  const [row] = await sql<{ at: Date }[]>`select (((now() at time zone ${tz})::date - 1)::timestamp + time '12:00') at time zone ${tz} as at`;
  return row!.at;
}

describe('close_marathons in units (0105)', () => {
  it('the zone list follows users, an empty unit is not recomputed inside 10 minutes, and a late answer counts after that', async () => {
    const sql = await migrated('close_marathon_units');
    try {
      await sql`insert into core.users(id, first_name, region, timezone) values
        (${OWNER}, 'Owner', 'toshkent_sh', ${TZ}), (${FRIEND_A}, 'A', 'toshkent_sh', ${TZ}), (${FRIEND_B}, 'B', 'toshkent_sh', ${TZ})`;
      const tashkentAt = await yesterdayNoon(sql, TZ);
      const [tree] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility, created_at)
        values (${OWNER}, 'Owner', 'friends', 'link', ${tashkentAt}) returning id`;
      await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values
        (${tree!.id}::uuid, ${FRIEND_A}, 'A', 5, '[]', ${tashkentAt}), (${tree!.id}::uuid, ${FRIEND_B}, 'B', 4, '[]', ${tashkentAt})`;

      // the zone list is kept by the trigger: a new zone appears when a user with it is created
      await sql`insert into core.users(id, first_name, timezone) values (${PARIS_OWNER}, 'P', ${PARIS})`;
      const zones = (await sql<{ timezone: string }[]>`select timezone from core.marathon_zones order by 1`).map((z) => z.timezone);
      expect(zones).toEqual(expect.arrayContaining([TZ, PARIS]));

      // first run: Tashkent's yesterday closes with the owner first (2 friends)
      await sql`select core.close_marathons()`;
      const [top] = await sql`select r.user_id, r.score from core.marathon_results r join core.marathons m on m.id = r.marathon_id
                               where m.kind = 'guesses' and m.timezone = ${TZ} and m.day = (now() at time zone ${TZ})::date - 1`;
      expect({ user_id: Number(top!.user_id), score: top!.score }).toEqual({ user_id: OWNER, score: 2 });

      // Paris yesterday is empty: its unit is checked and not recomputed on the next run
      const [before] = await sql<{ checked_at: Date }[]>`select checked_at from core.marathon_checks
          where timezone = ${PARIS} and kind = 'guesses' and day = (now() at time zone ${PARIS})::date - 1`;
      expect(before).toBeDefined();
      await sql`select core.close_marathons()`;
      const [after] = await sql<{ checked_at: Date }[]>`select checked_at from core.marathon_checks
          where timezone = ${PARIS} and kind = 'guesses' and day = (now() at time zone ${PARIS})::date - 1`;
      expect(after!.checked_at.getTime()).toBe(before!.checked_at.getTime());

      // a late answer to Paris yesterday: not counted while the unit is fresh, counted once it is older than 10 minutes
      const parisAt = await yesterdayNoon(sql, PARIS);
      const [pTree] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic, visibility, created_at)
        values (${PARIS_OWNER}, 'P', 'friends', 'link', ${parisAt}) returning id`;
      await sql`insert into core.users(id, first_name, timezone) values (${PARIS_FRIEND}, 'F', ${PARIS})`;
      await sql`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at)
        values (${pTree!.id}::uuid, ${PARIS_FRIEND}, 'F', 5, '[]', ${parisAt})`;
      await sql`select core.close_marathons()`;
      const [none] = await sql`select count(*)::int as n from core.marathons where timezone = ${PARIS} and kind = 'guesses'
                               and day = (now() at time zone ${PARIS})::date - 1`;
      expect(none).toEqual({ n: 0 });

      await sql`update core.marathon_checks set checked_at = now() - interval '1 hour' where timezone = ${PARIS}`;
      await sql`select core.close_marathons()`;
      const [late] = await sql`select r.user_id, r.score from core.marathon_results r join core.marathons m on m.id = r.marathon_id
                                where m.kind = 'guesses' and m.timezone = ${PARIS} and m.day = (now() at time zone ${PARIS})::date - 1`;
      expect({ user_id: Number(late!.user_id), score: late!.score }).toEqual({ user_id: PARIS_OWNER, score: 1 });
    } finally {
      await sql.end();
    }
  });
});
