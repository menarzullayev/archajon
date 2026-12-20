// Moslik testi seed (packages/db/seed/compat.sql): every state and every answer value is in the data, only synthetic people are used,
// and the table's own rules refuse the wrong data (negative cases).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOAD_TEST_MIN_USER_ID } from '@archajon/shared';
import { makeEnv, reset, type Env } from './helpers.ts';

const SEED = readFileSync(resolve(import.meta.dirname, '../../../packages/db/seed/compat.sql'), 'utf8');
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const seed = () => env.admin.unsafe(SEED);
const T = (n: number) => `a0b00000-0000-4000-8000-00000000000${n}`;

describe('Moslik seed', () => {
  it('fills every state of compat_tests and every answer value, with the two kinds of test', async () => {
    await seed();
    const states = (await env.admin<{ state: string }[]>`select distinct state from core.compat_tests order by state`).map((r) => r.state);
    expect(states).toEqual(['answering', 'done', 'expired', 'invited']);
    const values = (await env.admin<{ answer: number }[]>`select distinct answer from core.compat_answers order by answer`).map((r) => r.answer);
    expect(values).toEqual([0, 1, 2, 3]);
    const [kinds] = await env.admin<{ open: number; partner: number; finished: number }[]>`
      select count(*) filter (where user_b is null)::int as open, count(*) filter (where user_b is not null)::int as partner,
             count(*) filter (where state = 'done')::int as finished from core.compat_tests`;
    expect(kinds).toEqual({ open: 2, partner: 2, finished: 1 });
  });

  it('uses synthetic people only, at or above the load-test id floor', async () => {
    await seed();
    const people = await env.admin<{ id: string }[]>`
      select u.id::text as id from core.users u where u.id in (select user_a from core.compat_tests union select user_b from core.compat_tests where user_b is not null)`;
    expect(people.length).toBeGreaterThan(0);
    for (const p of people) expect(Number(p.id)).toBeGreaterThanOrEqual(LOAD_TEST_MIN_USER_ID);
  });

  it('the finished test scores what the rules say for its two sheets (53)', async () => {
    await seed();
    const [row] = await env.admin<{ score: number }[]>`select score from core.compat_tests where id = ${T(4)}`;
    expect(row!.score).toBe(53);
  });

  it('is safe to run twice: the same rows, no duplicates', async () => {
    await seed();
    const before = await env.admin<{ n: number }[]>`select (select count(*) from core.compat_answers)::int as n from core.compat_tests limit 1`;
    await seed();
    const after = await env.admin<{ n: number }[]>`select (select count(*) from core.compat_answers)::int as n from core.compat_tests limit 1`;
    expect(after).toEqual(before);
  });
});

describe('Moslik table rules refuse wrong data', () => {
  beforeEach(async () => { await seed(); });
  const insertTest = (a: number, b: number | null, state: string, score: number | null = null) =>
    env.admin`insert into core.compat_tests (user_a, user_b, state, score) values (${a}, ${b}, ${state}, ${score})`;

  it('an open answering test must have its partner', async () => {
    await expect(insertTest(9000000000001001, null, 'answering')).rejects.toThrow();
  });
  it('a finished test must have a score, and an open test must not', async () => {
    await expect(insertTest(9000000000001001, 9000000000001002, 'done', null)).rejects.toThrow();
    await expect(insertTest(9000000000001001, null, 'invited', 50)).rejects.toThrow();
  });
  it('nobody takes their own test', async () => {
    await expect(insertTest(9000000000001001, 9000000000001001, 'answering')).rejects.toThrow();
  });
  it('an unknown state is refused', async () => {
    await expect(insertTest(9000000000001001, 9000000000001002, 'bogus')).rejects.toThrow();
  });
  it('an answer must be 0..3 and a position 1..10', async () => {
    await expect(env.admin`insert into core.compat_answers (test_id, user_id, position, answer) values (${T(3)}, 9000000000001002, 4, 4)`).rejects.toThrow();
    await expect(env.admin`insert into core.compat_answers (test_id, user_id, position, answer) values (${T(3)}, 9000000000001002, 11, 1)`).rejects.toThrow();
  });
  it('one answer per person per question', async () => {
    await expect(env.admin`insert into core.compat_answers (test_id, user_id, position, answer) values (${T(3)}, 9000000000001001, 1, 2)`).rejects.toThrow();
  });
});
