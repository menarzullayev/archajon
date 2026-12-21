import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const experiments = (token: string) => call(env, 'GET', '/v1/me/experiments', { token });

describe('experiments (B4 item 3)', () => {
  it('gives the caller one variant of each active experiment, the same on every call', async () => {
    const u = await mkUser(env, 1, 'Madina');
    const a = await experiments(u);
    expect(a.status).toBe(200);
    expect(['share', 'short']).toContain(a.json.experiments.home_share_label);
    const b = await experiments(u);
    expect(b.json).toEqual(a.json);
  });

  it('an experiment that is switched off is not listed (negative case)', async () => {
    const u = await mkUser(env, 2, 'Zarina');
    await env.admin`update core.experiments set active = false where key = 'home_share_label'`;
    expect((await experiments(u)).json.experiments).not.toHaveProperty('home_share_label');
    await env.admin`update core.experiments set active = true where key = 'home_share_label'`;
  });

  it('needs a session (401 without a token)', async () => {
    expect((await call(env, 'GET', '/v1/me/experiments', {})).status).toBe(401);
  });
});
