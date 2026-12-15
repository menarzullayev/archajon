// API-GAPS #13: W1-4: GET /v1/me/payments asks the ledger for the SESSION user's paid, not yet refunded packs only, passes pages through and never returns a charge id.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
let a: string;
beforeEach(async () => { await reset(env); a = await mkUser(env, 1, 'Alisher'); await mkUser(env, 2, 'Other'); });
const row = (id: number, stars = 19, requested = false) => ({ id, stars, points: 5, requested, createdAt: '2026-12-15T10:00:00.000Z' });

describe('GET /v1/me/payments', () => {
  it("returns the ledger's page under `payments` (ids only, no charge id) and pages with the cursor", async () => {
    env.ledger.paymentsRows = [row(9), row(8, 19, true), row(7)];
    const r = await call(env, 'GET', '/v1/me/payments?limit=2', { token: a });
    expect([r.status, r.json]).toEqual([200, { payments: [row(9), row(8, 19, true)], nextCursor: 8 }]);
    expect(r.text).not.toMatch(/charge/i);
    expect(env.ledger.paymentsAsked).toEqual([{ userId: 1, limit: 2, cursor: undefined }]);
    const p2 = await call(env, 'GET', '/v1/me/payments?limit=2&cursor=8', { token: a });
    expect([p2.json.payments.map((t: { id: number }) => t.id), p2.json.nextCursor]).toEqual([[7], null]);
  });

  it('always asks for the session user: no query or header can name another person', async () => {
    const t2 = await mkUser(env, 2);
    await call(env, 'GET', '/v1/me/payments?userId=1&user=1', { token: t2, headers: { 'x-user-id': '1' } });
    expect(env.ledger.paymentsAsked.map((x) => x.userId)).toEqual([2]);
  });

  it('defaults to 20 rows; a bad limit or cursor is 400 INVALID_QUERY; no token is 401; a ledger outage is 502 without details', async () => {
    await call(env, 'GET', '/v1/me/payments', { token: a });
    expect(env.ledger.paymentsAsked[0]!.limit).toBe(20);
    for (const q of ['?limit=0', '?limit=51', '?limit=x', '?cursor=0', '?cursor=x']) expect((await call(env, 'GET', `/v1/me/payments${q}`, { token: a })).json, q).toEqual({ error: 'INVALID_QUERY' });
    expect((await call(env, 'GET', '/v1/me/payments')).status).toBe(401);
    env.ledger.fail = true;
    const r = await call(env, 'GET', '/v1/me/payments', { token: a });
    expect([r.status, r.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(r.text).not.toContain('secret-ish');
  });
});
