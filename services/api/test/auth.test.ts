import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signSession } from '../src/auth.ts';
import { BOT_TOKEN, CORRECT, SESSION_KEY, call, guessBody, initDataFor, login, makeEnv, mkTree, mkUser, reset, seedQuestions, signInitData, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const alice = { id: 1001, first_name: 'Alice', username: 'alice', language_code: 'ru', is_premium: true };
const auth = (initData: string, extra: object = {}) => call(env, 'POST', '/v1/auth', { body: { initData, ...extra } });

describe('initData validation', () => {
  it('accepts valid initData, upserts the user and emits user.registered.v1 once', async () => {
    const r = await login(env, alice);
    expect(r.status).toBe(200);
    expect(r.json.user).toMatchObject({ id: 1001, firstName: 'Alice', languageCode: 'uz', timezone: 'Asia/Tashkent', isNew: true });
    const [u] = await env.admin`select * from core.users where id = 1001`;
    expect(u).toMatchObject({ username: 'alice', first_name: 'Alice', language_code: 'uz', is_premium: true });
    const again = await login(env, { ...alice, first_name: 'Alice2' });
    expect(again.json.user.isNew).toBe(false);
    const [u2] = await env.admin`select first_name from core.users where id = 1001`;
    expect(u2?.first_name).toBe('Alice2');
    const ob = await env.admin`select topic, payload from core.outbox`;
    expect(ob).toHaveLength(1);
    expect(ob[0]).toMatchObject({ topic: 'user.registered.v1', payload: { userId: 1001, referrerId: null } });
  });

  it('rejects a tampered hash', async () => {
    const good = initDataFor(env, alice);
    const bad = good.replace(/hash=([0-9a-f])/, (_, c: string) => `hash=${c === '0' ? '1' : '0'}`);
    expect((await auth(bad)).status).toBe(401);
    expect((await auth(bad)).json).toEqual({ error: 'INVALID_INIT_DATA' });
  });

  it('rejects modified user data (id swapped after signing)', async () => {
    const p = new URLSearchParams(initDataFor(env, alice));
    p.set('user', JSON.stringify({ ...alice, id: 9999 }));
    expect((await auth(p.toString())).status).toBe(401);
    expect(await env.admin`select 1 from core.users where id = 9999`).toHaveLength(0);
  });

  it('rejects initData signed with another bot token', async () => {
    expect((await auth(initDataFor(env, alice, { botToken: '999:other-bot-token-xxxxxxxxxxxxxxx' }))).status).toBe(401);
  });

  it('rejects missing, malformed and duplicated hash fields', async () => {
    const good = initDataFor(env, alice);
    const noHash = good.replace(/&?hash=[0-9a-f]+/, '');
    expect((await auth(noHash)).status).toBe(401);
    expect((await auth('hash=zz&auth_date=1')).status).toBe(401);
    expect((await auth(`${good}&auth_date=1`)).status).toBe(401); // duplicate key
    expect((await auth(good.toUpperCase())).status).toBe(401);
  });

  it('rejects expired auth_date (24 h default) and accepts just inside the window', async () => {
    const now = Math.floor(env.clock.ms / 1000);
    const old = await auth(initDataFor(env, alice, { authDate: now - 86_400 - 5 }));
    expect(old.status).toBe(401);
    expect(old.json).toEqual({ error: 'INIT_DATA_EXPIRED' });
    expect((await auth(initDataFor(env, alice, { authDate: now - 86_400 + 60 }))).status).toBe(200);
  });

  it('rejects auth_date more than 60 s in the future, tolerates small skew', async () => {
    const now = Math.floor(env.clock.ms / 1000);
    expect((await auth(initDataFor(env, alice, { authDate: now + 90 }))).status).toBe(401);
    expect((await auth(initDataFor(env, alice, { authDate: now + 30 }))).status).toBe(200);
  });

  it('honours a configured max age', async () => {
    const short = await makeEnv({ INITDATA_MAX_AGE_SECONDS: '60' });
    try {
      const now = Math.floor(short.clock.ms / 1000);
      const r = await call(short, 'POST', '/v1/auth', { body: { initData: initDataFor(short, alice, { authDate: now - 120 }) } });
      expect(r.status).toBe(401);
    } finally { await short.close(); }
  });

  it('rejects a bad or missing user payload even when the signature is valid', async () => {
    const auth_date = String(Math.floor(env.clock.ms / 1000));
    for (const user of ['not json', JSON.stringify({ id: -5, first_name: 'X' }), JSON.stringify({ id: 1.5, first_name: 'X' }), JSON.stringify({ id: 5 }), JSON.stringify({ id: 5, first_name: '' })]) {
      expect((await auth(signInitData({ auth_date, user }))).status).toBe(401);
    }
    expect((await auth(signInitData({ auth_date }))).status).toBe(401);
    expect((await auth(signInitData({ user: JSON.stringify(alice) }))).status).toBe(401); // no auth_date
  });

  it('never trusts the body for user identity (extra fields are rejected)', async () => {
    const r = await auth(initDataFor(env, alice), { user: { id: 5, first_name: 'Evil' } });
    expect(r.status).toBe(400);
  });

  it('ARCHA.32: a new account is Uzbek whatever Telegram says (pt-BR here); a saved choice survives the next login', async () => {
    await login(env, { id: 1002, first_name: 'Bob', language_code: 'pt-BR' });
    const [u] = await env.admin`select language_code from core.users where id = 1002`;
    expect(u?.language_code).toBe('uz');
    await env.admin`update core.users set language_code = 'ru' where id = 1002`;
    await login(env, { id: 1002, first_name: 'Bob', language_code: 'pt-BR' });
    expect((await env.admin`select language_code from core.users where id = 1002`)[0]?.language_code).toBe('ru');
  });

  // API-GAPS #15: a blocked person gets a session that reaches only the decision, the appeal and the data rights (the middleware, not the token, enforces it)
  it('a banned user logs in to a restricted session: restricted=true, 403 BANNED everywhere but the appeal routes', async () => {
    await login(env, alice);
    await env.admin`update core.users set banned_at = now() where id = 1001`;
    const r = await login(env, alice);
    expect([r.status, r.json.restricted, r.json.user.isNew]).toEqual([200, true, false]);
    for (const [m, p] of [['GET', '/v1/me'], ['GET', '/v1/trees/me'], ['GET', '/v1/me/balance']] as const) expect((await call(env, m, p, { token: r.token })).json, p).toEqual({ error: 'BANNED' });
    for (const p of ['/v1/me/moderation', '/v1/me/deletion', '/v1/me/export']) expect((await call(env, 'GET', p, { token: r.token })).status, p).toBeLessThan(404);
    expect((await call(env, 'POST', '/v1/moderation/999/appeal', { token: r.token, body: { body: 'this was a mistake, please look again' } })).json.error).not.toBe('BANNED');
    // the same token is a normal session once the ban is lifted
    await env.admin`update core.users set banned_at = null where id = 1001`;
    expect((await call(env, 'GET', '/v1/me', { token: r.token })).status).toBe(200);
    expect((await login(env, alice)).json.restricted).toBe(false);
  });
});

describe('session tokens', () => {
  it('every /v1 route requires a bearer token', async () => {
    for (const [m, p] of [['GET', '/v1/me'], ['PUT', '/v1/me'], ['GET', '/v1/questions'], ['POST', '/v1/trees'], ['GET', '/v1/trees/me'], ['GET', '/v1/trees/me/letters'],
      ['GET', '/v1/leaderboard?scope=day'], ['GET', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666'], ['POST', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666/guess']] as const) {
      const r = await call(env, m, p, m === 'GET' ? {} : { body: {} });
      expect([m, p, r.status, r.json]).toEqual([m, p, 401, { error: 'UNAUTHORIZED' }]);
    }
  });

  it('rejects malformed, forged, wrong-key and expired tokens', async () => {
    const t = (await login(env, alice)).token;
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { headers: { authorization: t } })).status).toBe(401); // no "Bearer"
    expect((await call(env, 'GET', '/v1/me', { token: 'garbage' })).status).toBe(401);
    expect((await call(env, 'GET', '/v1/me', { token: t.slice(0, -2) + 'xx' })).status).toBe(401);

    // forged payload (other uid) with the original signature
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ uid: 1, iat: 0, exp: 9_999_999_999 })).toString('base64url');
    expect((await call(env, 'GET', '/v1/me', { token: `${forged}.${sig}` })).status).toBe(401);
    expect(body).toBeTruthy();

    // signed with the BOT_TOKEN instead of SESSION_KEY
    expect((await call(env, 'GET', '/v1/me', { token: signSession(1001, env.clock.ms, 900, BOT_TOKEN) })).status).toBe(401);
    expect(SESSION_KEY).not.toBe(BOT_TOKEN);

    // expired after 15 minutes
    env.clock.ms += 15 * 60_000 + 1000;
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(401);
  });

  it('rejects a valid token whose user no longer exists, and banned users', async () => {
    const ghost = signSession(424242, env.clock.ms, 900, SESSION_KEY);
    expect((await call(env, 'GET', '/v1/me', { token: ghost })).status).toBe(401);
    const t = await mkUser(env, 77);
    await env.admin`update core.users set banned_at = now() where id = 77`;
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(403);
  });
});

describe('referral', () => {
  async function ownerWithTree() {
    await seedQuestions(env);
    const t = await mkUser(env, 500, 'Owner');
    return mkTree(env, t);
  }

  it('sets referrer_id for a NEW user and emits the outbox event; opening the app credits NOTHING (ARCHA.62 B5)', async () => {
    const treeId = await ownerWithTree();
    const r = await login(env, { id: 600, first_name: 'New' }, `tree_${treeId}`);
    expect(r.status).toBe(200);
    const [u] = await env.admin`select referrer_id from core.users where id = 600`;
    expect(u?.referrer_id).toBe(500);
    const ob = await env.admin`select payload from core.outbox where topic = 'user.registered.v1'`;
    expect(ob[0]?.payload).toEqual({ userId: 600, referrerId: 500 });
    expect(env.ledger.calls).toEqual([]);
  });

  it('B5: the referral point is paid when the newcomer creates their own tree, once', async () => {
    const treeId = await ownerWithTree();
    const t = (await login(env, { id: 600, first_name: 'New' }, `tree_${treeId}`)).token;
    await mkTree(env, t);
    expect(env.ledger.calls).toEqual([{ referrerId: 500, newUserId: 600 }]);
  });

  it('B5: ... or when the newcomer guesses on the INVITER\'s tree; a guess on somebody else\'s tree pays nothing', async () => {
    const treeId = await ownerWithTree();
    const other = await mkTree(env, await mkUser(env, 501, 'Other'));
    const t = (await login(env, { id: 600, first_name: 'New' }, `tree_${treeId}`)).token;
    expect((await call(env, 'POST', `/v1/trees/${other}/guess`, { token: t, body: guessBody(CORRECT, 'New') })).status).toBe(201);
    expect(env.ledger.calls).toEqual([]);
    const r = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: t, body: guessBody(CORRECT, 'New') });
    expect(r.status).toBe(201);
    expect(r.json).not.toHaveProperty('ownerId');
    expect(env.ledger.calls).toEqual([{ referrerId: 500, newUserId: 600 }]);
  });

  it('B5: a user nobody invited triggers no referral call; a failing ledger never fails the tree or the guess', async () => {
    const treeId = await ownerWithTree();
    const plain = await mkUser(env, 650, 'Plain');
    expect((await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: plain, body: guessBody(CORRECT, 'P') })).status).toBe(201);
    expect(env.ledger.calls).toEqual([]);
    const t = (await login(env, { id: 600, first_name: 'New' }, `tree_${treeId}`)).token;
    env.ledger.fail = true;
    expect((await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: t, body: guessBody(CORRECT, 'New') })).status).toBe(201);
  });

  it('also reads the SIGNED start_param inside initData (and prefers it over the body)', async () => {
    const treeId = await ownerWithTree();
    const r = await call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 601, first_name: 'S' }, { startParam: `tree_${treeId}` }), startParam: 'tree_00000000-0000-4000-8000-000000000000' } });
    expect(r.status).toBe(200);
    const [u] = await env.admin`select referrer_id from core.users where id = 601`;
    expect(u?.referrer_id).toBe(500);
  });

  it('cannot be overwritten: an existing user logging in with another tree link keeps referrer', async () => {
    const treeId = await ownerWithTree();
    await login(env, { id: 600, first_name: 'New' }, `tree_${treeId}`);
    const t2 = await mkUser(env, 501, 'Second');
    const tree2 = await call(env, 'POST', '/v1/trees', { token: t2, body: { title: 'T2', topic: 'family', questions: Array.from({ length: 10 }, (_, i) => ({ questionId: i + 11, correct: 0 })) } });
    expect(tree2.status).toBe(201);
    expect((await login(env, { id: 600, first_name: 'New' }, `tree_${tree2.json.id}`)).status).toBe(200);   // the repeat login still works (the DB trigger would refuse a rewrite)
    const [u] = await env.admin`select referrer_id from core.users where id = 600`;
    expect(u?.referrer_id).toBe(500);
    expect(env.ledger.calls).toHaveLength(0); // opening the app credits nothing; the inviter of record stays 500
  });

  it('never self-refers and does not credit existing users', async () => {
    const treeId = await ownerWithTree();
    const r = await login(env, { id: 500, first_name: 'Owner' }, `tree_${treeId}`);
    expect(r.status).toBe(200);
    const [u] = await env.admin`select referrer_id from core.users where id = 500`;
    expect(u?.referrer_id).toBeNull();
    expect(env.ledger.calls).toHaveLength(0);
  });

  it('ignores unknown trees and malformed params without failing login', async () => {
    for (const sp of ['tree_00000000-0000-4000-8000-000000000000', 'tree_notauuid', 'other_x', 'tree_', "tree_'; drop table core.users;--"]) {
      const r = await login(env, { id: 700 + sp.length, first_name: 'X' }, sp);
      expect(r.status).toBe(200);
    }
    expect(await env.admin`select 1 from core.users where referrer_id is not null`).toHaveLength(0);
    expect(env.ledger.calls).toHaveLength(0);
  });

  it('a failing ledger never fails login and the referrer is still recorded', async () => {
    const treeId = await ownerWithTree();
    env.ledger.fail = true;
    const r = await login(env, { id: 600, first_name: 'New' }, `tree_${treeId}`);
    expect(r.status).toBe(200);
    expect(r.token).toBeTruthy();
    const [u] = await env.admin`select referrer_id from core.users where id = 600`;
    expect(u?.referrer_id).toBe(500);
  });
});
