// Moslik testi (B2): an invite, the join, ten answers about myself, the score. Only the two people in a test may see it (404 for everyone else).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

const A = 9_000_000_100_001, B = 9_000_000_100_002, C = 9_000_000_100_003;
let ta = '', tb = '', tc = '';
beforeEach(async () => {
  await reset(env);
  ta = await mkUser(env, A, 'Ali'); tb = await mkUser(env, B, 'Bobur'); tc = await mkUser(env, C, 'Cho\'lpon');
});

async function invite(token = ta): Promise<string> {
  const r = await call(env, 'POST', '/v1/compat', { token });
  expect(r.status).toBe(201);
  return r.json.id;
}
const join = (token: string, id: string) => call(env, 'POST', `/v1/compat/${id}/join`, { token });
const answer = (token: string, id: string, position: number, value: number) =>
  call(env, 'POST', `/v1/compat/${id}/answers`, { token, body: { position, answer: value } });
async function answerAll(token: string, id: string, value: number): Promise<void> {
  for (let p = 1; p <= 10; p++) expect((await answer(token, id, p, value)).status).toBe(200);
}

describe('POST /v1/compat', () => {
  it('opens an invite: a test with no partner yet, lapsing after 7 days', async () => {
    const r = await call(env, 'POST', '/v1/compat', { token: ta });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), expiresAt: expect.any(String) });
    const [row] = await env.admin`select user_a, user_b, state, score from core.compat_tests where id = ${r.json.id}`;
    expect(row).toEqual({ user_a: A, user_b: null, state: 'invited', score: null });
  });
  it('allows three open invites at once, then refuses the fourth', async () => {
    await invite(); await invite(); await invite();
    const r = await call(env, 'POST', '/v1/compat', { token: ta });
    expect(r.status).toBe(409);
    expect(r.json.error ?? r.json.code).toBe('TOO_MANY_OPEN');
  });
  it('needs a login', async () => {
    expect((await call(env, 'POST', '/v1/compat')).status).toBe(401);
  });
});

describe('POST /v1/compat/:id/join', () => {
  it('the second person opens the link: the test is answering and the inviter is told', async () => {
    const id = await invite();
    const r = await join(tb, id);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ state: 'answering' });
    const [n] = await env.admin`select kind, user_id from core.notifications where user_id = ${A} and kind = 'compat_joined'`;
    expect(n).toEqual({ kind: 'compat_joined', user_id: A });
  });
  it('a second tap by the same partner is fine; a third person is refused', async () => {
    const id = await invite();
    await join(tb, id);
    expect((await join(tb, id)).status).toBe(200);
    const third = await join(tc, id);
    expect(third.status).toBe(404);                         // the same answer as an unknown id: a full test reveals nothing
  });
  it('the inviter cannot join their own invite', async () => {
    const id = await invite();
    const r = await join(ta, id);
    expect(r.status).toBe(409);
    expect(r.json.error ?? r.json.code).toBe('OWN_INVITE');
  });
  it('a lapsed invite is gone: 410', async () => {
    const id = await invite();
    await env.admin`update core.compat_tests set created_at = now() - interval '8 days' where id = ${id}`;
    const r = await join(tb, id);
    expect(r.status).toBe(410);
    const [row] = await env.admin`select state from core.compat_tests where id = ${id}`;
    expect(row!.state).toBe('expired');
  });
});

describe('POST /v1/compat/:id/answers', () => {
  it('no answers before the partner has joined', async () => {
    const id = await invite();
    const r = await answer(ta, id, 1, 0);
    expect(r.status).toBe(409);
    expect(r.json.error ?? r.json.code).toBe('NOT_ANSWERING');
  });
  it('rejects a position or an answer out of range, and any extra field', async () => {
    const id = await invite();
    await join(tb, id);
    for (const body of [{ position: 0, answer: 1 }, { position: 11, answer: 1 }, { position: 1, answer: 4 }, { position: 1, answer: -1 }, { position: 1, answer: 1, extra: true }]) {
      expect((await call(env, 'POST', `/v1/compat/${id}/answers`, { token: tb, body })).status).toBe(400);
    }
  });
  it('one answer per question is final', async () => {
    const id = await invite();
    await join(tb, id);
    expect((await answer(tb, id, 1, 2)).status).toBe(200);
    const again = await answer(tb, id, 1, 0);
    expect(again.status).toBe(409);
    expect(again.json.error ?? again.json.code).toBe('ALREADY_ANSWERED');
    const [row] = await env.admin`select answer from core.compat_answers where test_id = ${id} and user_id = ${B} and position = 1`;
    expect(row!.answer).toBe(2);
  });
  it('the tenth answer of the second person finishes the test: the score is 100 for identical sheets, and both are told', async () => {
    const id = await invite();
    await join(tb, id);
    await answerAll(ta, id, 1);
    await answerAll(tb, id, 1);
    const [row] = await env.admin`select state, score, finished_at from core.compat_tests where id = ${id}`;
    expect(row).toEqual({ state: 'done', score: 100, finished_at: expect.any(Date) });
    for (const u of [A, B]) {
      const [n] = await env.admin`select kind from core.notifications where user_id = ${u} and kind = 'compat_done'`;
      expect(n).toEqual({ kind: 'compat_done' });
    }
  });
  it('opposite poles on every question score 0', async () => {
    const id = await invite();
    await join(tb, id);
    await answerAll(ta, id, 0);
    await answerAll(tb, id, 3);
    const [row] = await env.admin`select score from core.compat_tests where id = ${id}`;
    expect(row!.score).toBe(0);
  });
  it('the result is final: no answer after the test is done', async () => {
    const id = await invite();
    await join(tb, id);
    await answerAll(ta, id, 1);
    await answerAll(tb, id, 1);
    const r = await answer(tb, id, 1, 3);
    expect(r.status).toBe(409);
  });
  it('a lapsed test accepts no answers: 410', async () => {
    const id = await invite();
    await join(tb, id);
    await env.admin`update core.compat_tests set created_at = now() - interval '8 days' where id = ${id}`;
    expect((await answer(tb, id, 1, 1)).status).toBe(410);
  });
});

describe('GET /v1/compat/:id and GET /v1/compat', () => {
  it('my own answers only, the partner\'s progress as a number, never the partner\'s answers', async () => {
    const id = await invite();
    await join(tb, id);
    await answer(ta, id, 1, 0);
    await answer(ta, id, 2, 3);
    await answer(tb, id, 5, 1);
    const mine = await call(env, 'GET', `/v1/compat/${id}`, { token: ta });
    expect(mine.status).toBe(200);
    expect(mine.json).toMatchObject({ state: 'answering', isInviter: true, partnerName: 'Bobur', partnerAnsweredCount: 1 });
    expect(mine.json.myAnswers).toEqual([{ position: 1, answer: 0 }, { position: 2, answer: 3 }]);
    expect(mine.json.score).toBeNull();
    expect(mine.text).not.toContain('"position":5');
    const theirs = await call(env, 'GET', `/v1/compat/${id}`, { token: tb });
    expect(theirs.json).toMatchObject({ isInviter: false, partnerName: 'Ali', partnerAnsweredCount: 2 });
    expect(theirs.json.myAnswers).toEqual([{ position: 5, answer: 1 }]);
  });
  it('after the result both see the same score and the per-question labels', async () => {
    const id = await invite();
    await join(tb, id);
    await answerAll(ta, id, 0);
    await answerAll(tb, id, 2);
    const r = await call(env, 'GET', `/v1/compat/${id}`, { token: tb });
    expect(r.json.state).toBe('done');
    expect(r.json.score).toBe(Math.round((10 * 1 * 100) / 30));
    expect(r.json.labels).toEqual(Array(10).fill('apart'));
    // idea 48: the result by category, the same for both people
    expect(r.json.categories).toEqual([{ key: 'rhythm', score: 33 }, { key: 'talk', score: 33 }, { key: 'home', score: 33 }, { key: 'choices', score: 33 }]);
    expect((await call(env, 'GET', `/v1/compat/${id}`, { token: ta })).json.categories).toEqual(r.json.categories);
  });
  it('idea 48: before both sheets are in there is no category result', async () => {
    const id = await invite();
    await join(tb, id);
    await answerAll(ta, id, 0);
    expect((await call(env, 'GET', `/v1/compat/${id}`, { token: ta })).json.categories).toBeNull();
  });
  it('the list holds only my tests, newest first', async () => {
    const mineOnly = await invite();
    const other = await invite(tc);
    const r = await call(env, 'GET', '/v1/compat', { token: ta });
    expect(r.status).toBe(200);
    expect(r.json.tests.map((t: { id: string }) => t.id)).toEqual([mineOnly]);
    expect(r.json.tests.map((t: { id: string }) => t.id)).not.toContain(other);
  });
});

describe('IDOR: a stranger sees and touches nothing', () => {
  it('a test id of someone else is 404 on every route, never 403', async () => {
    const id = await invite();
    await join(tb, id);
    expect((await call(env, 'GET', `/v1/compat/${id}`, { token: tc })).status).toBe(404);
    expect((await join(tc, id)).status).toBe(404);            // a stranger cannot join a test that already has its partner
    expect((await answer(tc, id, 1, 1)).status).toBe(404);
    const [row] = await env.admin`select count(*)::int as n from core.compat_answers where test_id = ${id}`;
    expect(row!.n).toBe(0);
  });
  it('a stranger finds nothing in the list, and a bad id is 400', async () => {
    await invite();
    expect((await call(env, 'GET', '/v1/compat', { token: tc })).json.tests).toEqual([]);
    expect((await call(env, 'GET', '/v1/compat/not-a-uuid', { token: ta })).status).toBe(400);
  });
});
