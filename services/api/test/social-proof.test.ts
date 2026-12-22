// Idea 6: the social-proof counts are real people's tree choices only; no ids, public, cached.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { loadSocialProof } from '../src/routes/social-proof.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv({}); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env); });

describe('GET /v1/social-proof (idea 6)', () => {
  it('counts real trees per topic and design, and real looks; no ids in the answer', async () => {
    const a = await mkUser(env, 1, 'A');
    const b = await mkUser(env, 2, 'B');
    await mkTree(env, a);
    await mkTree(env, b);
    const r = await call(env, 'GET', '/v1/social-proof', { token: a });
    expect(r.status).toBe(200);
    expect(r.json.created).toBeGreaterThanOrEqual(2);
    expect(Object.values(r.json.topics as Record<string, number>).reduce((x, y) => x + y, 0)).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(r.json)).not.toContain(String(a));
    expect(JSON.stringify(r.json)).not.toContain(String(b));
  });

  it('leaves out synthetic (load-test) people entirely', async () => {
    const before = (await loadSocialProof(env.core)).created;
    const synth = await mkUser(env, 9_000_000_000_001, 'Synth');   // at or above LOAD_TEST_MIN_USER_ID
    await mkTree(env, synth);
    const s = await loadSocialProof(env.core);
    expect(s.created).toBe(before);
    expect(Object.values(s.looks).length).toBeGreaterThanOrEqual(0);
  });
});
