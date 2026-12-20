// ARCHA.62: the bot's points screens ask the API through HMAC doors. Money stays in the ledger (faked here); the API checks the person and maps answers.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, CORRECT, guessBody, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

const KEY = 'k0123456789';
const spend = (uid: number, itemId: string, key = KEY) => internalCall(env, 'POST', `/internal/users/${uid}/points/spend`, { itemId, key });

describe('GET /internal/users/:id/points', () => {
  it('home screen numbers: balance, friend credits and Pro come from the ledger', async () => {
    env.ledger.entitlementsAnswer = { userId: 47, pro: { active: true, until: '2031-01-01T00:00:00.000Z', renews: false }, items: [] };
    const r = await internalCall(env, 'GET', '/internal/users/47/points');
    expect([r.status, r.json]).toEqual([200, { balance: 12, referral: { count: 3, points: 3 }, pro: { active: true, until: '2031-01-01T00:00:00.000Z' } }]);
    env.ledger.entitlementsAnswer = null;
    expect((await internalCall(env, 'GET', '/internal/users/47/points')).json.pro).toEqual({ active: false, until: null });
  });
  it('is refused without a valid signature and with a bad id; a ledger that is down is 502 without details', async () => {
    expect((await call(env, 'GET', '/internal/users/47/points')).status).toBe(401);
    expect((await internalCall(env, 'GET', '/internal/users/abc/points')).status).toBe(400);
    env.ledger.fail = true;
    const r = await internalCall(env, 'GET', '/internal/users/47/points');
    expect([r.status, r.json.error]).toEqual([502, 'PAYMENT_UNAVAILABLE']);
    expect(r.text).not.toContain('12345');
  });
});

describe('POST /internal/users/:id/points/spend', () => {
  it('spends only the three chat items; the ledger key is built from the person, the item and the press', async () => {
    env.ledger.proUntil = '2031-02-01T00:00:00.000Z';
    const r = await spend(5, 'pro_30d');
    expect([r.status, r.json]).toEqual([200, { charged: 3, balance: 17, duplicate: false, proUntil: '2031-02-01T00:00:00.000Z' }]);
    expect(env.ledger.spends).toEqual([{ userId: 5, itemId: 'pro_30d', idempotencyKey: `chat:5:pro_30d:${KEY}` }]);
    expect((await spend(5, 'all_card_designs', 'other-press-1')).status).toBe(200);
    for (const bad of ['ai_video', 'design', 'retry', 'letter_unlock']) expect((await spend(5, bad)).status, bad).toBe(400);
    expect(env.ledger.spends).toHaveLength(2);
    expect((await internalCall(env, 'POST', '/internal/users/5/points/spend', { itemId: 'pro_30d', key: 'short' })).status).toBe(400);
    expect((await internalCall(env, 'POST', '/internal/users/5/points/spend', { itemId: 'pro_30d', key: KEY, userId: 9 })).status).toBe(400);   // the person comes from the path only
  });
  it('maps the ledger refusals: no points, already owned, an active Stars subscription, unknown item', async () => {
    for (const [status, code] of [[409, 'INSUFFICIENT_POINTS'], [409, 'ALREADY_OWNED'], [409, 'PRO_SUBSCRIPTION_ACTIVE'], [404, 'UNKNOWN_ITEM']] as const) {
      env.ledger.spendError = { status, code };
      const r = await spend(5, 'pro_30d');
      expect([r.status, r.json.error], code).toEqual([status, code]);
    }
    env.ledger.spendError = null; env.ledger.fail = true;
    expect((await spend(5, 'pro_30d')).status).toBe(502);
  });
});

describe('POST /internal/users/:id/points/invoice', () => {
  it('asks the ledger for the pack (the ledger prices it) in the person\'s language; unknown packs never reach the ledger', async () => {
    await mkUser(env, 6); await env.admin`update core.users set language_code = 'ru' where id = 6`;
    const r = await internalCall(env, 'POST', '/internal/users/6/points/invoice', { packId: 'pack_25' });
    expect([r.status, r.json.points, r.json.stars, typeof r.json.link]).toEqual([200, 25, r.json.stars, 'string']);
    expect(env.ledger.invoices).toEqual([expect.objectContaining({ userId: 6, itemId: 'pack_25', lang: 'ru' })]);
    expect((await internalCall(env, 'POST', '/internal/users/6/points/invoice', { packId: 'pack_7' })).status).toBe(404);
    expect((await internalCall(env, 'POST', '/internal/users/6/points/invoice', { packId: 'pro' })).status).toBe(400);
    expect(env.ledger.invoices).toHaveLength(1);
    env.ledger.invoiceError = { status: 429, code: 'TOO_MANY_OPEN_INVOICES' };
    expect((await internalCall(env, 'POST', '/internal/users/6/points/invoice', { packId: 'pack_5' })).status).toBe(429);
  });
});

describe('POST /internal/users/:id/points/transfer', () => {
  it('sends points to an existing, not banned friend through the ledger; never to oneself or to a stranger', async () => {
    await mkUser(env, 7); await mkUser(env, 8);
    const ok = await internalCall(env, 'POST', '/internal/users/7/points/transfer', { toUserId: 8, amount: 5, key: KEY });
    expect([ok.status, ok.json]).toEqual([200, { balance: 7, duplicate: false }]);
    expect(env.ledger.transfers).toEqual([{ fromUserId: 7, toUserId: 8, amount: 5, idempotencyKey: `tr:7:${KEY}` }]);
    expect((await internalCall(env, 'POST', '/internal/users/7/points/transfer', { toUserId: 7, amount: 5, key: KEY })).status).toBe(422);
    expect((await internalCall(env, 'POST', '/internal/users/7/points/transfer', { toUserId: 999, amount: 5, key: KEY })).status).toBe(404);
    await env.admin`update core.users set banned_at = now() where id = 8`;
    expect((await internalCall(env, 'POST', '/internal/users/7/points/transfer', { toUserId: 8, amount: 5, key: KEY })).status).toBe(404);
    for (const amount of [0, 51, -1, 1.5]) expect((await internalCall(env, 'POST', '/internal/users/7/points/transfer', { toUserId: 8, amount, key: KEY })).status, String(amount)).toBe(400);
    expect(env.ledger.transfers).toHaveLength(1);
    await env.admin`update core.users set banned_at = null where id = 8`;
    for (const [status, code] of [[409, 'INSUFFICIENT_POINTS'], [429, 'TRANSFER_DAILY_LIMIT']] as const) {
      env.ledger.spendError = { status, code };
      const r = await internalCall(env, 'POST', '/internal/users/7/points/transfer', { toUserId: 8, amount: 5, key: KEY });
      expect([r.status, r.json.error], code).toEqual([status, code]);
    }
  });
});

describe('GET /internal/users/:id/marathon (today, in the person\'s own cohort)', () => {
  const rows = (r: { json: any }) => r.json.rows.map((x: any) => [x.rank, x.name, x.score, x.mine]);
  async function guessers(treeToken: string, treeId: string, n: number, base: number) {
    for (let i = 0; i < n; i++) {
      const t = await mkUser(env, base + i, `G${base + i}`);
      expect((await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: t, body: guessBody(CORRECT, `G${base + i}`) })).status).toBe(201);
    }
  }
  it('"guesses": ranks owners by today\'s guesses, with the caller\'s own row marked; paging and total are capped at 10 x 10', async () => {
    const a = await mkUser(env, 1, 'Ali'); const b = await mkUser(env, 2, 'Bobur');
    const ta = await mkTree(env, a); const tb = await mkTree(env, b);
    await guessers(a, ta, 3, 100); await guessers(b, tb, 1, 200);
    const r = await internalCall(env, 'GET', '/internal/users/2/marathon?kind=guesses');
    expect(r.status).toBe(200);
    expect(rows(r)).toEqual([[1, 'Ali', 3, false], [2, 'Bobur', 1, true]]);
    expect(r.json).toMatchObject({ kind: 'guesses', page: 1, pages: 1, total: 2, me: { rank: 2, score: 1 } });
    expect((await internalCall(env, 'GET', '/internal/users/2/marathon?kind=guesses&page=2')).json).toMatchObject({ rows: [], page: 2, me: { rank: 2, score: 1 } });   // my place is returned on any page
    expect((await internalCall(env, 'GET', '/internal/users/100/marathon?kind=guesses')).json.me).toBeNull();    // a guesser with no tree is not ranked
  });
  it('"invites": a friend who came through the link counts when they create a tree or guess on the inviter\'s tree', async () => {
    const a = await mkUser(env, 1, 'Ali'); const ta = await mkTree(env, a);
    for (const id of [10, 11, 12]) { await mkUser(env, id); await env.admin`update core.users set referrer_id = 1 where id = ${id}`; }
    await mkTree(env, await mkUser(env, 10));
    expect((await call(env, 'POST', `/v1/trees/${ta}/guess`, { token: await mkUser(env, 11), body: guessBody(CORRECT, 'F') })).status).toBe(201);
    const r = await internalCall(env, 'GET', '/internal/users/1/marathon?kind=invites');
    expect(rows(r)).toEqual([[1, 'Ali', 2, true]]);
  });
  it('a person who hides their name is shown as the anonymous label to others, and by name to themselves', async () => {
    const a = await mkUser(env, 1, 'Ali'); const b = await mkUser(env, 2, 'Bobur');
    const ta = await mkTree(env, a); await mkTree(env, b);
    await guessers(a, ta, 2, 100);
    await env.admin`insert into core.user_settings(user_id, show_name_publicly) values (1, false)`;
    const others = await internalCall(env, 'GET', '/internal/users/2/marathon?kind=guesses');
    expect(others.json.rows[0].name).not.toBe('Ali');
    expect(others.json.rows[0].name.length).toBeGreaterThan(0);
    expect((await internalCall(env, 'GET', '/internal/users/1/marathon?kind=guesses')).json.rows[0].name).toBe('Ali');
  });
  it('rejects a bad kind or page, an unknown person; needs the signature', async () => {
    await mkUser(env, 1);
    for (const q of ['', '?kind=all', '?kind=guesses&page=0', '?kind=guesses&page=11']) expect((await internalCall(env, 'GET', `/internal/users/1/marathon${q}`)).status, q).toBe(400);
    expect((await call(env, 'GET', '/internal/users/1/marathon?kind=guesses')).status).toBe(401);
  });
  it('a bot-only person (no core.users row yet) gets the Tashkent standings with me: null, not a 404', async () => {
    const a = await mkUser(env, 1, 'Ali'); const ta = await mkTree(env, a);
    await guessers(a, ta, 2, 100);
    const r = await internalCall(env, 'GET', '/internal/users/999/marathon?kind=guesses');
    expect(r.status).toBe(200);
    expect(rows(r)).toEqual([[1, 'Ali', 2, false]]);
    expect(r.json).toMatchObject({ kind: 'guesses', page: 1, pages: 1, total: 1, me: null });
    expect((await internalCall(env, 'GET', '/internal/users/999/marathon?kind=invites')).json).toMatchObject({ kind: 'invites', rows: [], me: null });
  });
  it('a deleted person stays 404', async () => {
    await mkUser(env, 3);
    await env.admin`update core.users set deleted_at = now() where id = 3`;
    expect((await internalCall(env, 'GET', '/internal/users/3/marathon?kind=guesses')).status).toBe(404);
  });
  it('the day is the person\'s local day: a guess made before the local midnight does not count today', async () => {
    const a = await mkUser(env, 1, 'Ali'); const ta = await mkTree(env, a);
    await guessers(a, ta, 1, 100);
    await env.admin`update core.guesses set created_at = now() - interval '40 hours'`;
    expect((await internalCall(env, 'GET', '/internal/users/1/marathon?kind=guesses')).json).toMatchObject({ total: 0, rows: [], me: null, pages: 1 });
  });
});
