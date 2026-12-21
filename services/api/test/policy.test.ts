import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string;
let treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  treeId = await mkTree(env, owner);
  await env.admin`insert into core.countries(code, name_en) values ('QC', 'C'), ('QB', 'B') on conflict do nothing`;
  await env.admin`insert into core.country_policies(country_code, mode) values ('QC', 'blocked'), ('QB', 'limited') on conflict (country_code) do update set mode = excluded.mode`;
});

const inCountry = async (id: number, country: string) => {
  const token = await mkUser(env, id, `P${id}`);
  await env.admin`update core.users set country_code = ${country}, country_source = 'self' where id = ${id}`;
  return token;
};

describe('country policies (B4 item 4)', () => {
  it('a blocked country: no new tree and no answer (403 FEATURE_BLOCKED), and the policy says so', async () => {
    const u = await inCountry(2, 'QC');
    const make = await call(env, 'POST', '/v1/trees', { token: u, body: { title: 'X', topic: 'friends', questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) } });
    expect(make.status).toBe(403);
    expect(make.json.error).toBe('FEATURE_BLOCKED');
    const ans = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: u, body: guessBody(CORRECT, 'Q') });
    expect(ans.json.error).toBe('FEATURE_BLOCKED');
    const p = await call(env, 'GET', '/v1/me/policy', { token: u });
    expect(p.json).toMatchObject({ country: 'QC', mode: 'blocked', features: { create_tree: false, answer: false, gifts: false } });
  });

  it('a limited country: answers still work, new trees and gifts do not', async () => {
    const u = await inCountry(3, 'QB');
    const ans = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: u, body: guessBody(CORRECT, 'L') });
    expect(ans.status).toBe(201);
    const p = await call(env, 'GET', '/v1/me/policy', { token: u });
    expect(p.json.features).toEqual({ create_tree: false, answer: true, gifts: false });
  });

  it('a person without a country gets the default rule and every feature', async () => {
    const u = await mkUser(env, 4, 'Nodir');
    const p = await call(env, 'GET', '/v1/me/policy', { token: u });
    expect(p.json).toMatchObject({ country: null, mode: 'allowed', minAge: 13, purchaseMinAge: 16, features: { create_tree: true, answer: true, gifts: true } });
  });

  it('needs a session', async () => {
    expect((await call(env, 'GET', '/v1/me/policy', {})).status).toBe(401);
  });
});
