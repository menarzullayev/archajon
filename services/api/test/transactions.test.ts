// API-GAPS #13: GET /v1/me/transactions asks the ledger for the SESSION user's history only and passes pages through.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
let a: string;
beforeEach(async () => { await reset(env); a = await mkUser(env, 1, 'Alisher'); await mkUser(env, 2, 'Other'); });
const row = (id: number, delta: number, reason: string, chargeId: string | null = null) => ({ id, delta, balanceAfter: 10, reason, chargeId, createdAt: '2026-12-15T10:00:00.000Z' });

describe('GET /v1/me/transactions', () => {
  it('returns the ledger\'s page under `transactions`, with the charge id of a purchase', async () => {
    env.ledger.entriesRows = [row(9, 5, 'purchase_pack', 'ch-77'), row(8, -3, 'spend_ai_image'), row(7, 1, 'referral')];
    const r = await call(env, 'GET', '/v1/me/transactions?limit=2', { token: a });
    expect([r.status, r.json]).toEqual([200, { transactions: [row(9, 5, 'purchase_pack', 'ch-77'), row(8, -3, 'spend_ai_image')], nextCursor: 8 }]);
    expect(env.ledger.entriesAsked).toEqual([{ userId: 1, limit: 2, cursor: undefined }]);
    const p2 = await call(env, 'GET', '/v1/me/transactions?limit=2&cursor=8', { token: a });
    expect([p2.json.transactions.map((t: { id: number }) => t.id), p2.json.nextCursor]).toEqual([[7], null]);
  });

  it('always asks for the session user: no query or header can name another person', async () => {
    const t2 = await mkUser(env, 2);
    await call(env, 'GET', '/v1/me/transactions?userId=1&user=1', { token: t2, headers: { 'x-user-id': '1' } });
    expect(env.ledger.entriesAsked.map((x) => x.userId)).toEqual([2]);
  });

  it('defaults to 20 rows; a bad limit or cursor is 400 INVALID_QUERY; no token is 401; a ledger outage is 502 without details', async () => {
    await call(env, 'GET', '/v1/me/transactions', { token: a });
    expect(env.ledger.entriesAsked[0]!.limit).toBe(20);
    for (const q of ['?limit=0', '?limit=51', '?limit=x', '?cursor=0', '?cursor=x']) expect((await call(env, 'GET', `/v1/me/transactions${q}`, { token: a })).json, q).toEqual({ error: 'INVALID_QUERY' });
    expect((await call(env, 'GET', '/v1/me/transactions')).status).toBe(401);
    env.ledger.fail = true;
    const r = await call(env, 'GET', '/v1/me/transactions', { token: a });
    expect([r.status, r.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(r.text).not.toContain('secret-ish');
  });
});
