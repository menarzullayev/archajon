// decision 102 A: the inviter of a first /start ref_<id> (the bot's /internal/users/:id/source) becomes the newcomer's referrer when the account is created.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, login, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env); });

const startRef = (id: number, referrerId: number) => internalCall(env, 'POST', `/internal/users/${id}/source`, { src: 'ref', referrerId });
const referrerOf = async (id: number) => (await env.admin`select referrer_id from core.users where id = ${id}`)[0]?.referrer_id ?? null;

describe('referral on the first /start (decision 102 A)', () => {
  it('a new person who came with /start ref_<id> gets that person as referrer when they open the app', async () => {
    await mkUser(env, 500, 'Inviter');
    expect((await startRef(610, 500)).json).toEqual({ recorded: true });
    const r = await login(env, { id: 610, first_name: 'Friend' });
    expect(r.status).toBe(200);
    expect(await referrerOf(610)).toBe(500);
    expect((await env.admin`select payload from core.outbox where topic = 'user.registered.v1' and (payload->>'userId')::bigint = 610`)[0]?.payload).toEqual({ userId: 610, referrerId: 500 });
  });

  it('the friend\'s own tree then pays the inviter (the existing +1 rule, unchanged)', async () => {
    await mkUser(env, 500, 'Inviter');
    await startRef(611, 500);
    const token = (await login(env, { id: 611, first_name: 'Friend' })).token;
    await mkTree(env, token);
    expect(env.ledger.calls).toEqual([{ referrerId: 500, newUserId: 611 }]);
  });

  it('SELF-REFERRAL: a person cannot be their own inviter', async () => {
    await mkUser(env, 620, 'Self');
    await startRef(620, 620);
    expect(await referrerOf(620)).toBeNull();
    expect(await env.admin`select 1 from core.user_sources where user_id = 620 and referrer_id is not null`).toHaveLength(0);
  });

  it('an inviter who has no account (or was deleted) is never stored', async () => {
    await startRef(630, 999);
    await login(env, { id: 630, first_name: 'Friend' });
    expect(await referrerOf(630)).toBeNull();
    await mkUser(env, 640, 'Gone');
    await env.admin`update core.users set deleted_at = now() where id = 640`;
    await startRef(641, 640);
    await login(env, { id: 641, first_name: 'Friend2' });
    expect(await referrerOf(641)).toBeNull();
  });

  it('an existing account is NEVER given a referrer afterwards (the bot saw /start ref_ again)', async () => {
    await mkUser(env, 500, 'Inviter');
    await mkUser(env, 650, 'Already here');
    await startRef(650, 500);   // the source row is kept for any person, the inviter never
    await login(env, { id: 650, first_name: 'Already here' });
    expect(await referrerOf(650)).toBeNull();
  });

  it('the first /start wins: a second ref_ with another inviter changes nothing', async () => {
    await mkUser(env, 500, 'First');
    await mkUser(env, 501, 'Second');
    await startRef(660, 500);
    expect((await startRef(660, 501)).json).toEqual({ recorded: false });
    await login(env, { id: 660, first_name: 'Friend' });
    expect(await referrerOf(660)).toBe(500);
  });

  it('a person who first started with a plain source keeps it and gets no inviter from a later ref_', async () => {
    await mkUser(env, 500, 'Inviter');
    await internalCall(env, 'POST', '/internal/users/670/source', { src: 'ig' });
    expect((await startRef(670, 500)).json).toEqual({ recorded: false });
    await login(env, { id: 670, first_name: 'Friend' });
    expect(await referrerOf(670)).toBeNull();
    expect(await env.admin`select source from core.user_sources where user_id = 670`).toEqual([{ source: 'ig' }]);
  });

  it('a bad referrer id is refused and nothing is stored', async () => {
    for (const referrerId of [0, -1, 1.5, 'x']) {
      const r = await internalCall(env, 'POST', '/internal/users/680/source', { src: 'ref', referrerId });
      expect(r.status).toBe(400);
    }
    expect(await env.admin`select 1 from core.user_sources where user_id = 680`).toHaveLength(0);
  });

  it('the tree link still works and wins over a ref_ inviter when both are present', async () => {
    await mkUser(env, 500, 'TreeOwner');
    await mkUser(env, 501, 'RefInviter');
    const treeId = await mkTree(env, (await login(env, { id: 500, first_name: 'TreeOwner' })).token);
    await startRef(690, 501);
    const r = await login(env, { id: 690, first_name: 'Friend' }, `tree_${treeId}`);
    expect(r.status).toBe(200);
    expect(await referrerOf(690)).toBe(500);
  });

  it('the internal route still needs the bot signature', async () => {
    const r = await call(env, 'POST', '/internal/users/691/source', { body: { src: 'ref', referrerId: 500 } });
    expect([401, 403]).toContain(r.status);
  });
});
