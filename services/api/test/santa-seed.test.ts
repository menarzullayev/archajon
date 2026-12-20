// The Qorbobo seed (packages/db/seeds/santa.seed.sql): synthetic only, every state value present, every rule the draw keeps still true in it, and it is safe to run twice.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeEnv, reset, type Env } from './helpers.ts';

const SEED = join(fileURLToPath(new URL('../../../packages/db/seeds/santa.seed.sql', import.meta.url)));
const SYNTHETIC_USER = 9_000_000_000_000n;
const SYNTHETIC_CHAT = -9_000_000_000_000n;

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const runSeed = async () => env.admin.unsafe(readFileSync(SEED, 'utf8'));

describe('the Qorbobo seed', () => {
  it('fills every santa table, with every value of every state column', async () => {
    await runSeed();
    const count = async (t: string) => Number((await env.admin.unsafe(`select count(*)::int as n from core.${t}`))[0]!.n);
    for (const t of ['santa_rooms', 'santa_members', 'santa_wishes', 'santa_draws', 'santa_exclusions']) expect(await count(t)).toBeGreaterThan(0);
    const states = (await env.admin`select distinct state from core.santa_rooms order by state`).map((r) => r.state);
    expect(states).toEqual(['closed', 'drawn', 'open']);
    const withTarget = Number((await env.admin`select count(*)::int as n from core.santa_members where target_id is not null`)[0]!.n);
    const withoutTarget = Number((await env.admin`select count(*)::int as n from core.santa_members where target_id is null`)[0]!.n);
    expect(withTarget).toBeGreaterThan(0);
    expect(withoutTarget).toBeGreaterThan(0);
    const rounds = (await env.admin`select round from core.santa_draws group by round order by round`).map((r) => r.round);
    expect(rounds).toEqual([1, 2]);
    const longest = await env.admin`select max(char_length(wish))::int as n from core.santa_wishes`;
    expect(longest[0]!.n).toBe(300);
    const grouped = await env.admin`select count(*)::int as n from core.santa_rooms where chat_id is not null`;
    expect(grouped[0]!.n).toBeGreaterThan(0);
    const linked = await env.admin`select count(*)::int as n from core.santa_rooms where chat_id is null`;
    expect(linked[0]!.n).toBeGreaterThan(0);
  });

  it('keeps the draw rules: nobody gives to self, every drawn member gives and receives once, no excluded pair is made', async () => {
    await runSeed();
    const rooms = await env.admin`select id, state from core.santa_rooms`;
    for (const room of rooms) {
      const members = await env.admin<{ user_id: string; target_id: string | null }[]>`select user_id, target_id from core.santa_members where room_id = ${room.id}`;
      const drawn = members.filter((m) => m.target_id !== null);
      if (room.state === 'open') { expect(drawn).toHaveLength(0); continue; }
      expect(drawn).toHaveLength(members.length);
      expect(new Set(drawn.map((m) => m.target_id)).size).toBe(members.length);
      for (const m of drawn) expect(m.target_id).not.toBe(m.user_id);
      const ex = await env.admin<{ a: string; b: string }[]>`select a, b from core.santa_exclusions where room_id = ${room.id}`;
      const target = new Map(drawn.map((m) => [m.user_id, m.target_id]));
      for (const e of ex) {
        expect(target.get(e.a)).not.toBe(e.b);
        expect(target.get(e.b)).not.toBe(e.a);
      }
    }
  });

  it('is synthetic only: people from 9e12 up, group chats from -9e12 down; no real person or group is in it', async () => {
    await runSeed();
    const users = await env.admin<{ id: string }[]>`select id from core.users where first_name like 'Seed %'`;
    expect(users.length).toBe(10);
    for (const u of users) expect(BigInt(u.id) >= SYNTHETIC_USER).toBe(true);
    const santaUsers = await env.admin<{ id: string }[]>`
      select distinct user_id as id from core.santa_members union select organizer_id from core.santa_rooms
      union select user_id from core.santa_wishes`;
    for (const u of santaUsers) expect(BigInt(u.id) >= SYNTHETIC_USER).toBe(true);
    const chats = await env.admin<{ chat_id: string }[]>`select chat_id from core.santa_rooms where chat_id is not null`;
    for (const c of chats) expect(BigInt(c.chat_id) <= SYNTHETIC_CHAT).toBe(true);
    const groups = await env.admin<{ chat_id: string }[]>`select chat_id from core.groups`;
    for (const g of groups) expect(BigInt(g.chat_id) <= SYNTHETIC_CHAT).toBe(true);
  });

  it('is safe to run twice: the second run changes nothing', async () => {
    await runSeed();
    const snap = async () => JSON.stringify(await env.admin`
      select (select count(*) from core.santa_rooms) r, (select count(*) from core.santa_members) m, (select count(*) from core.santa_wishes) w,
             (select count(*) from core.santa_draws) d, (select count(*) from core.santa_exclusions) e, (select count(*) from core.users where first_name like 'Seed %') u`);
    const before = await snap();
    await runSeed();
    expect(await snap()).toBe(before);
  });

  it('the seed rows are rejected by the database when they break a rule (the constraints are real)', async () => {
    await runSeed();
    // a wish of 301 characters, a self target, a second room with the same open chat, an exclusion of a person with self: all refused
    await expect(env.admin`insert into core.santa_wishes (room_id, user_id, wish) values ('5a000000-0000-4000-8000-000000000001', 9000000000003, ${'b'.repeat(301)})`).rejects.toThrow();
    await expect(env.admin`update core.santa_members set target_id = user_id where room_id = '5a000000-0000-4000-8000-000000000002' and user_id = 9000000000005`).rejects.toThrow();
    await expect(env.admin`insert into core.santa_rooms (chat_id, organizer_id, state, invite_code) values (-9000000000001, 9000000000002, 'open', 'SEEDTWIN01')`).rejects.toThrow();
    await expect(env.admin`insert into core.santa_exclusions (room_id, a, b) values ('5a000000-0000-4000-8000-000000000001', 9000000000001, 9000000000001)`).rejects.toThrow();
    await expect(env.admin`update core.santa_rooms set state = 'archived' where id = '5a000000-0000-4000-8000-000000000001'`).rejects.toThrow();
  });
});
