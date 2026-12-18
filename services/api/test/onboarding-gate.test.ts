// Onboarding v2: a person who has not accepted the terms yet may READ a friend's tree and quiz and the first-screen numbers; everything else stays closed, and nothing about them is recorded.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, guessBody, makeEnv, mkFreshUser, mkTree, mkUser, seedQuestions, type Env } from './helpers.ts';

let env: Env;
let owner: string;
let treeId: string;
let leap = 0;
beforeAll(async () => {
  env = await makeEnv();
  await seedQuestions(env);
  owner = await mkUser(env, 9001, 'Egasi');
  treeId = await mkTree(env, owner);
});
afterAll(async () => { await env.close(); });
// the stats are cached per process on the shared test clock: each test moves it far ahead
const fresh = () => { env.clock.ms = Date.now() + (++leap) * 3_600_000; };

describe('a person who has not accepted the terms or declared an age', () => {
  it('may read a friend\'s tree and quiz', async () => {
    const t = await mkFreshUser(env, 9101, 'Yangi');
    const tree = await call(env, 'GET', `/v1/trees/${treeId}`, { token: t });
    expect(tree.status).toBe(200);
    expect(tree.json.id).toBe(treeId);
    const quiz = await call(env, 'GET', `/v1/trees/${treeId}/quiz`, { token: t });
    expect(quiz.status).toBe(200);
    expect(quiz.json.questions).toHaveLength(10);
    expect(JSON.stringify(quiz.json)).not.toContain('correct');
  });

  it('is refused everything else: submitting, their own tree, other reads, writes', async () => {
    const t = await mkFreshUser(env, 9102, 'Yangi');
    const guess = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: t, body: guessBody([0, 1, 2, 3, 0, 1, 2, 3, 0, 1]) });
    expect([guess.status, guess.json.error]).toEqual([403, 'CONSENT_REQUIRED']);
    for (const [method, path] of [['GET', '/v1/trees/me'], ['GET', `/v1/trees/${treeId}/ornaments`], ['GET', '/v1/me/daily'], ['GET', '/v1/me/balance'], ['PATCH', `/v1/trees/${treeId}`], ['PUT', `/v1/trees/${treeId}/visibility`], ['DELETE', `/v1/trees/${treeId}`]] as const) {
      const r = await call(env, method, path, { token: t, body: method === 'GET' ? undefined : {} });
      expect(r.status, `${method} ${path}`).toBe(403);
      expect(r.json.error, `${method} ${path}`).toBe('CONSENT_REQUIRED');
    }
  });

  it('records nothing about the person: opening the tree is not counted until they accepted the terms', async () => {
    const t = await mkFreshUser(env, 9103, 'Yangi');
    await call(env, 'GET', `/v1/trees/${treeId}`, { token: t });
    const [none] = await env.admin`select count(*)::int as n from core.tree_opens where viewer_id = 9103`;
    expect(none!.n).toBe(0);
    const accepted = await mkUser(env, 9104, 'Qabul');
    await call(env, 'GET', `/v1/trees/${treeId}`, { token: accepted });
    const [one] = await env.admin`select count(*)::int as n from core.tree_opens where viewer_id = 9104`;
    expect(one!.n).toBe(1);
  });

  it('a missing age alone (terms accepted) also reads; a refused age reads nothing', async () => {
    const t = await mkFreshUser(env, 9105, 'Yangi');
    await env.admin`insert into core.user_consents (user_id, kind, version, granted) values (9105, 'terms', ${env.config.CONSENT_TERMS_VERSION}, true), (9105, 'privacy', ${env.config.CONSENT_PRIVACY_VERSION}, true)`;
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: t })).status).toBe(200);
    const kid = await mkFreshUser(env, 9106, 'Bola');
    await env.admin`insert into core.user_consents (user_id, kind, version, granted) values (9106, 'terms', ${env.config.CONSENT_TERMS_VERSION}, true), (9106, 'privacy', ${env.config.CONSENT_PRIVACY_VERSION}, true)`;
    expect((await call(env, 'PUT', '/v1/me/age', { token: kid, body: { band: 'under13' } })).status).toBe(200);   // the account is wiped; the row keeps the id and the band
    const r = await call(env, 'GET', `/v1/trees/${treeId}`, { token: kid });
    expect(r.status).not.toBe(200);   // under 13: the sessions are revoked (401); a band the country does not allow answers 403 AGE_RESTRICTED (covered by the gate order test)
    expect(['UNAUTHORIZED', 'AGE_RESTRICTED']).toContain(r.json.error);
  });

  it('the open read is only GET: HEAD-less writes and other methods on the same path stay closed', async () => {
    const t = await mkFreshUser(env, 9107, 'Yangi');
    const r = await call(env, 'POST', `/v1/trees/${treeId}`, { token: t, body: {} });
    expect(r.status).not.toBe(200);
    expect(r.json?.error).not.toBe(undefined);
  });
});

describe('GET /v1/stats', () => {
  it('needs a signed-in person, but not the terms', async () => {
    fresh();
    expect((await call(env, 'GET', '/v1/stats')).status).toBe(401);
    const t = await mkFreshUser(env, 9110, 'Yangi');
    const r = await call(env, 'GET', '/v1/stats', { token: t });
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(['days', 'players']);
  });

  it('players only above 1 000 (here: no), days only inside the 45-day window', async () => {
    const t = await mkFreshUser(env, 9111, 'Yangi');
    env.clock.ms = Date.parse('2026-12-18T05:00:00Z');
    expect((await call(env, 'GET', '/v1/stats', { token: t })).json).toEqual({ players: null, days: 14 });
    env.clock.ms = Date.parse('2026-12-31T10:00:00Z') + 60_000 * (++leap);   // a new token: the old one expired with the clock jump
    const later = await mkFreshUser(env, 9112, 'Yangi');
    const r = await call(env, 'GET', '/v1/stats', { token: later });
    expect(r.json).toEqual({ players: null, days: null });
  });
});
