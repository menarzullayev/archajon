// API-GAPS #13: GET /v1/entries/:userId, one page of a person's points history.
import { afterAll, describe, expect, it } from 'vitest';
import { call, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); });
const credit = (u: number, n: number, key: string) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: key });
const pay = (u: number, charge: string) => post('/v1/stars/paid', { userId: u, telegramChargeId: charge, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: 'pack_5', userId: u }), totalAmount: 19, currency: 'XTR' });

describe('GET /v1/entries/:userId', () => {
  it('is empty for a person with no history', async () => {
    const r = await call('GET', `/v1/entries/${uid()}`);
    expect([r.status, r.json.entries, r.json.nextCursor]).toEqual([200, [], null]);
  });

  it('lists only that person\'s entries, newest first, with the running balance and the charge id of a purchase', async () => {
    const u = uid(), other = uid();
    await credit(other, 7, `e-${other}-a`);
    await credit(u, 3, `e-${u}-a`);
    expect((await pay(u, `ch-${u}-e`)).status).toBe(200);
    await post('/v1/spend', { userId: u, itemId: 'retry', idempotencyKey: `job-${u}-e` });
    const r = await call('GET', `/v1/entries/${u}`);
    expect(r.json.userId).toBe(u);
    expect(r.json.entries.map((e: any) => [e.reason, e.delta > 0, e.chargeId])).toEqual([['spend_retry', false, null], ['purchase_pack', true, `ch-${u}-e`], ['admin_adjust', true, null]]);
    const bal = r.json.entries.map((e: any) => e.balanceAfter);
    expect(bal[0]).toBe(bal[1] + r.json.entries[0].delta);
    expect(r.json.entries.every((e: any) => typeof e.createdAt === 'string' && Number.isInteger(e.id))).toBe(true);
    expect(JSON.stringify(r.json)).not.toMatch(/idempotency|tgcharge|ref"/);   // the raw keys stay inside the ledger
  });

  it('pages by cursor without gaps or repeats, even when a new entry arrives between two pages', async () => {
    const u = uid();
    for (let i = 0; i < 5; i++) await credit(u, 1, `e-${u}-p${i}`);
    const p1 = (await call('GET', `/v1/entries/${u}?limit=2`)).json;
    await credit(u, 1, `e-${u}-late`);
    const p2 = (await call('GET', `/v1/entries/${u}?limit=2&cursor=${p1.nextCursor}`)).json;
    const p3 = (await call('GET', `/v1/entries/${u}?limit=2&cursor=${p2.nextCursor}`)).json;
    const ids = [...p1.entries, ...p2.entries, ...p3.entries].map((e: any) => e.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
    expect([p1.nextCursor, p2.nextCursor, p3.nextCursor]).toEqual([p1.entries[1].id, p2.entries[1].id, null]);
  });

  it('refuses a bad id, limit or cursor, and a call without a valid signature', async () => {
    const u = uid();
    for (const p of ['/v1/entries/abc', '/v1/entries/0', `/v1/entries/${u}?limit=0`, `/v1/entries/${u}?limit=51`, `/v1/entries/${u}?limit=x`, `/v1/entries/${u}?cursor=0`, `/v1/entries/${u}?cursor=x`]) expect((await call('GET', p)).status, p).toBe(400);
    expect((await call('GET', `/v1/entries/${u}`, undefined, { sig: 'f'.repeat(64) })).status).toBe(401);
    expect((await call('GET', `/v1/entries/${u}`, undefined, { ts: 1 })).status).toBe(401);
  });
});
