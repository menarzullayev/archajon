// Idea 19: one free spin a day, bonus spins for invited friends who played, the same key never spins twice, the pity row is kept.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let me: string; let meId: number;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  me = await mkUser(env, 1, 'Ali');
  meId = 1;
});
const spin = (key: string, token = me) => call(env, 'POST', '/v1/spin', { token, body: { key } });
const state = (token = me) => call(env, 'GET', '/v1/spin', { token });
const KEY = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** an invitee who really played: they answered a guess on someone else's tree */
async function invitePlayed(n: number) {
  const id = 100 + n;
  const token = await mkUser(env, id, `Friend${n}`);
  await env.admin`update core.users set referrer_id = ${meId} where id = ${id}`;
  const host = await mkTree(env, await mkUser(env, 500 + n, `Host${n}`));
  await call(env, 'POST', `/v1/trees/${host}/guess`, { token, body: guessBody(CORRECT) });
}

describe('daily spin (idea 19)', () => {
  it('a new person has the free spin, no bonus, pity 0 and an empty collection', async () => {
    const s = await state();
    expect(s.json).toMatchObject({ freeAvailable: true, bonusAvailable: 0, pity: { since: 0, guaranteeAt: 10 } });
    expect(s.json.collection.every((c: { count: number }) => c.count === 0)).toBe(true);
  });

  it('the free spin: one prize; the same key returns the same spin and does not spin again; a second key today is refused', async () => {
    const a = await spin(KEY(1));
    expect(a.status).toBe(200);
    expect(a.json).toMatchObject({ kind: 'free', replayed: false });
    const again = await spin(KEY(1));
    expect(again.json).toMatchObject({ kind: 'free', replayed: true, prize: a.json.prize });
    const rows = await env.admin<{ n: number }[]>`select count(*)::int as n from core.spin_results where user_id = ${meId}`;
    expect(rows[0]!.n).toBe(1);
    const second = await spin(KEY(2));
    expect(second.status).toBe(409);
    expect(second.json).toMatchObject({ error: 'NO_SPIN' });
    expect((await state()).json.freeAvailable).toBe(false);
  });

  it('a new day gives the free spin again', async () => {
    await spin(KEY(1));
    await env.admin`update core.spin_results set day = day - 1 where user_id = ${meId}`;
    const r = await spin(KEY(2));
    expect(r.json).toMatchObject({ kind: 'free', replayed: false });
  });

  it('invitees who did not play do not give spins; each one who played gives one bonus spin, and then no more', async () => {
    await spin(KEY(1));
    const idle = await mkUser(env, 900, 'Idle'); await env.admin`update core.users set referrer_id = ${meId} where id = 900`; void idle;
    expect((await state()).json.bonusAvailable).toBe(0);
    await invitePlayed(1); await invitePlayed(2); await invitePlayed(3);
    expect((await state()).json.bonusAvailable).toBe(3);
    for (const n of [2, 3, 4]) expect((await spin(KEY(n))).json).toMatchObject({ kind: 'bonus', replayed: false });
    expect((await spin(KEY(5))).status).toBe(409);
    expect((await state()).json.bonusAvailable).toBe(0);
  });

  it('the pity guarantee: the spin after SPIN_PITY_N - 1 spins without a rare is rare or better, and the counter resets', async () => {
    await spin(KEY(1));
    await invitePlayed(1);
    await env.admin`insert into core.spin_pity (user_id, since_rare) values (${meId}, 9) on conflict (user_id) do update set since_rare = 9`;
    const r = await spin(KEY(2));
    expect(['rare', 'epic', 'legendary']).toContain(r.json.prize.rarity);
    expect((await state()).json.pity.since).toBe(0);
  });

  it('parallel requests with one key produce one spin', async () => {
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => spin(KEY(7))));
    expect(all.every((r) => r.status === 200)).toBe(true);
    const prizes = new Set(all.map((r) => r.json.prize.id));
    expect(prizes.size).toBe(1);
    expect(all.filter((r) => r.json.replayed === false)).toHaveLength(1);
    const rows = await env.admin<{ n: number }[]>`select count(*)::int as n from core.spin_results where user_id = ${meId}`;
    expect(rows[0]!.n).toBe(1);
  });

  it('a collection: the prizes won, counted', async () => {
    await spin(KEY(1));
    const s = await state();
    const won = s.json.collection.filter((c: { count: number }) => c.count > 0);
    expect(won).toHaveLength(1);
    expect(won[0]!.count).toBe(1);
  });
});

// the day is the person's own: a person in another time zone gets the free spin on their own date
describe('daily spin day follows the person\'s time zone (idea 19)', () => {
  it('the stored day is the local date of the person\'s zone; the next local day gives the free spin again', async () => {
    await env.admin`update core.users set timezone = 'Pacific/Auckland' where id = ${meId}`;
    const [localRow] = await env.admin<{ local: string }[]>`select (now() at time zone 'Pacific/Auckland')::date::text as local`;
    const local = localRow!.local;
    const r = await spin(KEY(31));
    expect(r.json).toMatchObject({ kind: 'free', replayed: false });
    const [row] = await env.admin<{ day: string }[]>`select day::text as day from core.spin_results where user_id = ${meId} and idem_key = ${KEY(31)}`;
    expect(row!.day).toBe(local);
    expect((await state()).json.today).toBe(local);
    expect((await state()).json.freeAvailable).toBe(false);
    await env.admin`update core.spin_results set day = day - 1 where user_id = ${meId}`;
    expect((await state()).json.freeAvailable).toBe(true);
  });
});
