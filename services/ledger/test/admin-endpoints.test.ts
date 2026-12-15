import { afterAll, describe, expect, it } from 'vitest';
import { POINT_COSTS, POINT_PACKS, PRICES_VERSION, PRO_SUBSCRIPTION } from '@archajon/shared';
import { admin, call, nowSec, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
const auditCount = async (action: string, target: string) => Number((await sql`select count(*) as n from ledger.audit_log where action = ${action} and target_id = ${target}`)[0]!.n);
const code = () => `ADM${uid()}`.slice(0, 20);

describe('ARCHA.30 ledger admin side: promo codes', () => {
  it('create -> listed -> redeemable; the audit row says who; a second create is 409 PROMO_EXISTS and changes nothing', async () => {
    const c = code();
    const r = await post('/v1/promo-codes', { code: c, rewardPoints: 7, maxUses: 3, validTo: null, createdBy: 11 });
    expect([r.status, r.json]).toEqual([201, { code: c }]);
    expect(await auditCount('promo_create', c)).toBe(1);
    expect((await sql`select details from ledger.audit_log where action = 'promo_create' and target_id = ${c}`)[0]!.details).toMatchObject({ by: 11, rewardPoints: 7, maxUses: 3 });
    const list = await call('GET', '/v1/promo-codes');
    expect(list.json.promos.find((p: { code: string }) => p.code === c)).toEqual({ code: c, rewardPoints: 7, maxUses: 3, used: 0, validTo: null, active: true });
    const u = uid();
    expect((await post('/v1/promo/redeem', { userId: u, code: c })).json).toMatchObject({ duplicate: false });
    const dup = await post('/v1/promo-codes', { code: c, rewardPoints: 99, maxUses: 1, validTo: null, createdBy: 11 });
    expect([dup.status, dup.json]).toEqual([409, { error: 'PROMO_EXISTS' }]);
    expect((await sql`select reward_points from ledger.promo_codes where code = ${c}`)[0]!.reward_points).toBe(7);
    expect(await auditCount('promo_create', c)).toBe(1);
  });
  it('deactivate stops redemption, is audited, and an unknown code is 404', async () => {
    const c = code();
    await post('/v1/promo-codes', { code: c, rewardPoints: 2, maxUses: null, validTo: null, createdBy: 11 });
    const off = await post(`/v1/promo-codes/${c}/deactivate`, { by: 12 });
    expect([off.status, off.json]).toEqual([200, { code: c, active: false }]);
    expect(await auditCount('promo_deactivate', c)).toBe(1);
    expect((await post('/v1/promo/redeem', { userId: uid(), code: c })).status).toBe(404);
    expect((await post('/v1/promo-codes/NOPE9999/deactivate', { by: 12 })).json).toEqual({ error: 'PROMO_INVALID' });
  });
  it('refuses a bad body: lowercase or short code, 0 or 101 points, an extra field, a missing actor', async () => {
    for (const b of [{ code: 'lower', rewardPoints: 5 }, { code: 'ABC', rewardPoints: 5 }, { code: 'GOODCODE', rewardPoints: 0 }, { code: 'GOODCODE', rewardPoints: 101 }, { code: 'GOODCODE', rewardPoints: 5, extra: 1 }]) {
      expect((await post('/v1/promo-codes', { maxUses: null, validTo: null, createdBy: 1, ...b })).status, JSON.stringify(b)).toBe(400);
    }
    expect((await post('/v1/promo-codes', { code: 'GOODCODE', rewardPoints: 5, maxUses: null, validTo: null })).status).toBe(400);
    expect((await post('/v1/promo-codes/bad code/deactivate', { by: 1 })).status).toBe(400);
  });
  it('the admin routes need a valid signature like every ledger route', async () => {
    expect((await call('GET', '/v1/promo-codes', undefined, { sig: 'f'.repeat(64) })).status).toBe(401);
    expect((await call('POST', '/v1/prices/sync', { pricesVersion: PRICES_VERSION, by: 1 }, { ts: nowSec() - 31 })).status).toBe(401);
    expect((await call('GET', '/v1/reports/subscriptions', undefined, { key: 'another-key-another-key' })).status).toBe(401);
  });
});

describe('ARCHA.30 ledger admin side: subscription report', () => {
  it('answers the monthly counts of subscription events', async () => {
    const r = await call('GET', '/v1/reports/subscriptions');
    expect(r.status).toBe(200);
    expect(Array.isArray(r.json.subscriptions)).toBe(true);
    for (const s of r.json.subscriptions) expect(Object.keys(s).sort()).toEqual(['events', 'kind', 'month']);
  });
});

describe('ARCHA.30 ledger admin side: the price catalogue follows the deployed PRICES_VERSION', () => {
  const current = async (id: string) => (await sql`select points, stars from ledger.price_catalog where item_id = ${id} and valid_from <= now() and (valid_to is null or valid_to > now())`);
  it('with the catalogue equal to the code snapshot nothing changes and nothing is audited', async () => {
    const before = Number((await sql`select count(*) as n from ledger.price_catalog`)[0]!.n);
    const r = await post('/v1/prices/sync', { pricesVersion: PRICES_VERSION, by: 5 });
    expect([r.status, r.json]).toEqual([200, { version: PRICES_VERSION, changes: [] }]);
    expect(Number((await sql`select count(*) as n from ledger.price_catalog`)[0]!.n)).toBe(before);
  });
  it('a wrong version is refused with PRICES_VERSION_MISMATCH and the catalogue is untouched', async () => {
    await admin`update ledger.price_catalog set stars = 20 where item_id = 'pack_5' and valid_to is null`;
    try {
      const r = await post('/v1/prices/sync', { pricesVersion: '1999-01-01.1', by: 5 });
      expect([r.status, r.json]).toEqual([409, { error: 'PRICES_VERSION_MISMATCH' }]);
      expect((await current('pack_5'))[0]).toMatchObject({ stars: 20 });
    } finally {
      await post('/v1/prices/sync', { pricesVersion: PRICES_VERSION, by: 5 });
    }
  });
  it('drift is corrected by closing the old row and opening a new one (history kept, no overlap) and audited with the changes', async () => {
    await admin`update ledger.price_catalog set stars = 20 where item_id = 'pack_5' and valid_to is null`;
    await admin`delete from ledger.price_catalog where item_id = 'letter_unlock'`;
    const r = await post('/v1/prices/sync', { pricesVersion: PRICES_VERSION, by: 5 });
    expect(r.status).toBe(200);
    const changes = r.json.changes as { itemId: string; from: unknown; to: { points: number | null; stars: number | null } }[];
    expect(changes.map((c) => c.itemId).sort()).toEqual(['letter_unlock', 'pack_5']);
    expect(changes.find((c) => c.itemId === 'pack_5')).toMatchObject({ from: { points: 5, stars: 20 }, to: { points: 5, stars: 19 } });
    expect(changes.find((c) => c.itemId === 'letter_unlock')).toMatchObject({ from: null, to: { points: POINT_COSTS.letter_unlock, stars: null } });
    expect(await current('pack_5')).toHaveLength(1);
    expect((await current('pack_5'))[0]).toMatchObject({ stars: 19 });
    expect(Number((await sql`select count(*) as n from ledger.price_catalog where item_id = 'pack_5'`)[0]!.n)).toBeGreaterThanOrEqual(2);
    expect(await auditCount('prices_sync', PRICES_VERSION)).toBeGreaterThanOrEqual(1);
    // and the whole catalogue is the code snapshot again
    for (const p of POINT_PACKS) expect((await current(p.id))[0]).toMatchObject({ points: p.points, stars: p.stars });
    for (const [k, v] of Object.entries(POINT_COSTS)) expect((await current(k))[0]).toMatchObject({ points: v });
    expect((await current(PRO_SUBSCRIPTION.id))[0]).toMatchObject({ stars: PRO_SUBSCRIPTION.stars });
  });
  it('refuses a bad body (missing actor, extra field)', async () => {
    expect((await post('/v1/prices/sync', { pricesVersion: PRICES_VERSION })).status).toBe(400);
    expect((await post('/v1/prices/sync', { pricesVersion: PRICES_VERSION, by: 1, x: 1 })).status).toBe(400);
  });
});
