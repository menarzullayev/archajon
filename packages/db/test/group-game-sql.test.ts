// Owner decision 81, migration 0056: the group game's tables hold the rules the bot relies on (one open game per group, one reward per person
// and per group per day), the ledger accepts the new reason with its own earn limit, and erasing a person scrubs their name.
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

describe('0056 group game', () => {
  it('keeps the rules in the database, takes the new ledger reason and scrubs names on erasure', async () => {
    const sql = await migrated('mig_group_game');
    const game = async (chat: number, state = 'lobby') => (await sql<{ id: string }[]>`insert into bot.group_games(chat_id, lang, starter_id, state) values (${chat}, 'uz', 1, ${state}) returning id`)[0]!.id;

    // one open game per group; a finished one makes room
    const g1 = await game(-100);
    await expect(game(-100)).rejects.toThrow(/group_games_one_open/);
    await game(-101, 'playing');
    await sql`update bot.group_games set state = 'finished', finished_at = now() where id = ${g1}`;
    const g2 = await game(-100);

    // one rewarded game per group per day; the flag and the day go together
    await sql`update bot.group_games set state = 'finished', rewarded = true, reward_day = '2026-12-21', finished_at = now() where id = ${g1}`;
    await sql`update bot.group_games set state = 'finished', finished_at = now() where id = ${g2}`;
    await expect(sql`update bot.group_games set rewarded = true, reward_day = '2026-12-21' where id = ${g2}`).rejects.toThrow(/group_games_one_rewarded_a_day/);
    await expect(sql`update bot.group_games set rewarded = true where id = ${g2}`).rejects.toThrow();
    await sql`update bot.group_games set rewarded = true, reward_day = '2026-12-22' where id = ${g2}`;

    // one reward per person per day, whatever the game; places 1-3, points 1-5
    await sql`insert into bot.group_game_rewards(game_id, user_id, day, place, points) values (${g1}, 7, '2026-12-21', 1, 5)`;
    await expect(sql`insert into bot.group_game_rewards(game_id, user_id, day, place, points) values (${g2}, 7, '2026-12-21', 2, 3)`).rejects.toThrow(/user_id, day|group_game_rewards_user_id_day_key/);
    await expect(sql`insert into bot.group_game_rewards(game_id, user_id, day, place, points) values (${g2}, 8, '2026-12-22', 4, 1)`).rejects.toThrow();
    await expect(sql`insert into bot.group_game_rewards(game_id, user_id, day, place, points) values (${g2}, 8, '2026-12-22', 1, 6)`).rejects.toThrow();

    // a guess belongs to an existing round, one per person and round; four options exactly
    await sql`insert into bot.group_game_rounds(game_id, no, about_user, question) values (${g1}, 1, 1, ${sql.json({ body: 'q', options: ['a', 'b', 'c', 'd'] })})`;
    await sql`insert into bot.group_game_guesses(game_id, no, user_id, option) values (${g1}, 1, 2, 3)`;
    await expect(sql`insert into bot.group_game_guesses(game_id, no, user_id, option) values (${g1}, 1, 2, 0)`).rejects.toThrow();
    await expect(sql`insert into bot.group_game_guesses(game_id, no, user_id, option) values (${g1}, 2, 3, 0)`).rejects.toThrow();
    await expect(sql`insert into bot.group_game_guesses(game_id, no, user_id, option) values (${g1}, 1, 3, 4)`).rejects.toThrow();

    // the ledger takes the reason with a 5 a day limit
    expect(await sql`select per_user_per_day, max_per_event from ledger.earn_limits where reason = 'group_game'`).toEqual([{ per_user_per_day: 5, max_per_event: 5 }]);
    const [e] = await sql`select * from ledger.apply_entry(9, 5, 'group_game', 'g', 'k-9-1')`;
    expect(Number(e!.balance)).toBe(5);
    await expect(sql`select * from ledger.apply_entry(9, 1, 'group_game', 'g', 'k-9-2')`).rejects.toThrow(/AJ_EARN_LIMIT/);

    // erasure: the name goes, the guess goes, the reward row (the evidence of a booking) stays without any name
    await sql`insert into bot.group_game_players(game_id, user_id, name) values (${g1}, 2, 'Ali'), (${g1}, 3, 'Vali')`;
    await sql`select bot.anonymize_user(2)`;
    expect((await sql`select user_id, name from bot.group_game_players where game_id = ${g1} order by user_id`).map((r) => [Number(r.user_id), r.name])).toEqual([[2, '[deleted]'], [3, 'Vali']]);
    expect(await sql`select 1 from bot.group_game_guesses where user_id = 2`).toHaveLength(0);
    expect(await sql`select 1 from bot.group_game_rewards where user_id = 7`).toHaveLength(1);

    // deleting a game takes everything of it along
    await sql`delete from bot.group_games where id = ${g1}`;
    expect(await sql`select 1 from bot.group_game_players where game_id = ${g1}`).toHaveLength(0);
    expect(await sql`select 1 from bot.group_game_rewards where game_id = ${g1}`).toHaveLength(0);
    await sql.end();
  }, 120_000);
});
