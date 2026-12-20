// Kim bu? seed (scripts/seed-kim-bu.ts): every state and both kinds of guess are in the data, only synthetic people and chats are used,
// the seed is idempotent, and the API reads the seeded rounds as it reads real ones (author hidden while open, revealed when over).
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOAD_TEST_MIN_USER_ID, parseKeyRing } from '@archajon/shared';
import { seedKimBu } from '../scripts/seed-kim-bu.ts';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
const PEPPER = 'k'.repeat(40);
const P = { a: 9_000_000_000_001_001, b: 9_000_000_000_001_002, c: 9_000_000_000_001_003 };
const CHAT_1 = -9_000_000_000_002_001;
let ta = '', tb = '', tc = '';
beforeAll(async () => { env = await makeEnv({}, { secrets: { ring, pepper: PEPPER } }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  // the people first (their names and sign-in), then the seed adds groups, memberships and rounds
  ta = await mkUser(env, P.a, 'Seed Kim 1'); tb = await mkUser(env, P.b, 'Seed Kim 2'); tc = await mkUser(env, P.c, 'Seed Kim 3');
});

const counts = async () => (await env.admin`select (select count(*)::int from core.anon_secrets) as secrets, (select count(*)::int from core.anon_secret_guesses) as guesses`)[0]!;

describe('Kim bu? seed', () => {
  it('fills every state of anon_secrets and both kinds of guess; only synthetic people and chats', async () => {
    await seedKimBu(env.admin, ring, PEPPER);
    const states = (await env.admin<{ state: string }[]>`select distinct state from core.anon_secrets order by state`).map((r) => r.state);
    expect(states).toEqual(['hidden', 'open', 'removed']);
    expect(await counts()).toEqual({ secrets: 5, guesses: 4 });
    const chats = await env.admin<{ chat_id: string }[]>`select chat_id::text as chat_id from core.groups where title like 'Seed Kim bu%'`;
    expect(chats.length).toBe(2);
    for (const c of chats) expect(Number(c.chat_id)).toBeLessThanOrEqual(-9_000_000_000_000);
    const members = await env.admin<{ user_id: string }[]>`select user_id::text as user_id from core.group_members where chat_id in (select chat_id from core.groups where title like 'Seed Kim bu%')`;
    expect(members.length).toBeGreaterThan(0);
    for (const m of members) expect(Number(m.user_id)).toBeGreaterThanOrEqual(LOAD_TEST_MIN_USER_ID);
  });

  it('is safe to run twice: the same rows, no duplicates', async () => {
    await seedKimBu(env.admin, ring, PEPPER);
    const before = await counts();
    await seedKimBu(env.admin, ring, PEPPER);
    expect(await counts()).toEqual(before);
  });

  it('the API reads the seeded rounds as real ones: my right guess; the author shown only when the round is over', async () => {
    await seedKimBu(env.admin, ring, PEPPER);
    // B reads the open round: B guessed right on secret 1 (author A); the author is not shown yet
    const openB = await call(env, 'GET', `/v1/groups/${CHAT_1}/secrets`, { token: tb });
    expect(openB.status).toBe(200);
    const one = openB.json.secrets.find((s: { body: string }) => s.body === 'Men hech kimga aytmagan sirim bor');
    expect(one).toMatchObject({ closed: false, guessCount: 2, isMine: false, mine: { guessedUserId: P.a, correct: true }, revealed: null });
    expect(openB.text).not.toContain('Seed Kim 1');
    // the hidden and removed secrets are not listed; the closed one is, with its author revealed to the group
    expect(openB.json.secrets.length).toBe(2);
    const closed = openB.json.secrets.find((s: { body: string }) => s.body === 'Yozgi ta\'tilda Parijga borganman');
    expect(closed).toMatchObject({ closed: true, revealed: { id: P.b, name: 'Seed Kim 2' } });
    // A sees their own secret as theirs, and C's wrong guess stays C's
    const mineA = (await call(env, 'GET', `/v1/groups/${CHAT_1}/secrets`, { token: ta })).json.secrets;
    expect(mineA.find((s: { body: string }) => s.body === 'Men hech kimga aytmagan sirim bor')).toMatchObject({ isMine: true, mine: null });
    const cView = (await call(env, 'GET', `/v1/groups/${CHAT_1}/secrets`, { token: tc })).json.secrets;
    expect(cView.find((s: { body: string }) => s.body === 'Yozgi ta\'tilda Parijga borganman')).toMatchObject({ mine: { guessedUserId: P.a, correct: false } });
  });
});
