import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOOKS, LOOK_ALL_ITEM, LOOK_CATEGORIES, LOOK_PAID_ITEM_IDS, lookCatalogPrice, lookItemId } from '@archajon/shared';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const owns = (id: number, ...items: string[]) => { env.ledger.entitlementsAnswer = { userId: id, pro: { active: false }, items: items.map((item) => ({ id: item, source: 'stars' as const })) }; };
const pro = (id: number) => { env.ledger.entitlementsAnswer = { userId: id, pro: { active: true, until: '2030-01-01T00:00:00.000Z' }, items: [] }; };
const DEFAULTS = { theme: 'night', sky: 'aurora', star: 'particles', icons: 'duotone' };

describe('tree workshop looks (owner decisions 30, 31)', () => {
  it('catalog lists every look with its tier, price and ownership; free looks are owned and paid ones are not', async () => {
    const u = await mkUser(env, 2);
    const r = await call(env, 'GET', '/v1/looks', { token: u });
    expect(r.status).toBe(200);
    const all = LOOK_CATEGORIES.flatMap((c) => LOOKS[c].map((i) => ({ category: c, ...i })));
    expect(r.json.items).toHaveLength(all.length);
    for (const def of all) {
      const item = r.json.items.find((x: { itemId: string }) => x.itemId === lookItemId(def.category, def.id));
      expect(item, `${def.category}/${def.id}`).toBeTruthy();
      const price = lookCatalogPrice(def.tier);
      expect(item).toMatchObject({ category: def.category, id: def.id, tier: def.tier, stars: price.stars, points: price.points, owned: def.tier === 'free' });
    }
    expect(r.json.items.find((x: { itemId: string }) => x.itemId === 'look_theme_clay')).toMatchObject({ tier: 'rare', stars: 50, points: 12, owned: false });
    expect(r.json.items.find((x: { itemId: string }) => x.itemId === 'look_theme_aurora')).toMatchObject({ tier: 'regular', stars: 25, points: 6, owned: false });
    expect(r.json.look).toEqual(DEFAULTS);
    expect(r.json.pro).toBe(false);
  });

  it('a bought look, look_all and Pro each make a paid look owned; free looks stay owned', async () => {
    const u = await mkUser(env, 2);
    owns(2, 'look_theme_aurora');
    let r = await call(env, 'GET', '/v1/looks', { token: u });
    expect(r.json.items.find((x: { itemId: string }) => x.itemId === 'look_theme_aurora').owned).toBe(true);
    expect(r.json.items.find((x: { itemId: string }) => x.itemId === 'look_theme_clay').owned).toBe(false);

    owns(2, LOOK_ALL_ITEM);
    r = await call(env, 'GET', '/v1/looks', { token: u });
    for (const id of LOOK_PAID_ITEM_IDS.filter((x) => x !== LOOK_ALL_ITEM)) expect(r.json.items.find((x: { itemId: string }) => x.itemId === id).owned, id).toBe(true);

    pro(2);
    r = await call(env, 'GET', '/v1/looks', { token: u });
    expect(r.json.pro).toBe(true);
    for (const item of r.json.items) expect(item.owned, item.itemId).toBe(true);
  });

  it('saving a selection: only owned looks; free looks always; partial patches merge; /v1/me returns the resolved look', async () => {
    const u = await mkUser(env, 2);
    let r = await call(env, 'PUT', '/v1/me/look', { token: u, body: { theme: 'glass', icons: 'line' } });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ look: { ...DEFAULTS, theme: 'glass', icons: 'line' } });
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look).toEqual({ ...DEFAULTS, theme: 'glass', icons: 'line' });
    expect((await env.admin`select look from core.users where id = 2`)[0]!.look).toMatchObject({ theme: 'glass', icons: 'line' });

    r = await call(env, 'PUT', '/v1/me/look', { token: u, body: { star: 'classic' } });
    expect(r.json).toEqual({ look: { ...DEFAULTS, theme: 'glass', star: 'classic', icons: 'line' } });

    // a paid look that is not owned is refused and nothing is saved
    r = await call(env, 'PUT', '/v1/me/look', { token: u, body: { theme: 'aurora' } });
    expect([r.status, r.json]).toEqual([403, { error: 'NOT_OWNED' }]);
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look.theme).toBe('glass');

    // unknown ids, extra fields and an empty patch are invalid
    for (const body of [{ theme: 'zzz' }, { sky: 'aurora', extra: 1 }, {}, { icons: 5 }]) {
      r = await call(env, 'PUT', '/v1/me/look', { token: u, body });
      expect([r.status, r.json], JSON.stringify(body)).toEqual([400, { error: 'INVALID_BODY' }]);
    }

    owns(2, 'look_theme_clay');
    r = await call(env, 'PUT', '/v1/me/look', { token: u, body: { theme: 'clay' } });
    expect(r.status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look.theme).toBe('clay');

    owns(2, LOOK_ALL_ITEM);
    expect((await call(env, 'PUT', '/v1/me/look', { token: u, body: { sky: 'realistic' } })).status).toBe(200);
    pro(2);
    expect((await call(env, 'PUT', '/v1/me/look', { token: u, body: { star: 'neon' } })).status).toBe(200);
  });

  it('a look saved while Pro is active falls back to defaults after Pro ends (free choices stay)', async () => {
    const u = await mkUser(env, 2);
    pro(2);
    expect((await call(env, 'PUT', '/v1/me/look', { token: u, body: { theme: 'clay', sky: 'moon', star: 'neon' } })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look).toEqual({ theme: 'clay', sky: 'moon', star: 'neon', icons: 'duotone' });

    env.ledger.entitlementsAnswer = null;   // Pro has ended, nothing was bought
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look).toEqual({ ...DEFAULTS, sky: 'moon' });
    const cat = await call(env, 'GET', '/v1/looks', { token: u });
    expect(cat.json.look).toEqual({ ...DEFAULTS, sky: 'moon' });
    expect(cat.json.items.find((x: { itemId: string }) => x.itemId === 'look_theme_clay').owned).toBe(false);

    owns(2, 'look_theme_clay');
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look.theme).toBe('clay');
  });

  it('idea 50: the friends skies open by the friends of the caller\'s most guessed personal tree (silver 3, gold 10, diamond 25)', async () => {
    const u = await mkUser(env, 2);
    const tree = async (real: number, kind = 'personal', deleted = false, topic = 'friends') => { await env.admin`
      insert into core.trees(owner_id, title, topic, kind, guess_count, real_guess_count, deleted_at)
      values (2, 'T', ${topic}, ${kind}, ${real}, ${real}, ${deleted ? new Date() : null})`; };
    const sky = async () => {
      const r = await call(env, 'GET', '/v1/looks', { token: u });
      const of = (id: string) => r.json.items.find((x: { itemId: string }) => x.itemId === `look_sky_${id}`);
      return { friends: r.json.friends, silver: of('silver'), gold: of('gold'), diamond: of('diamond') };
    };
    let s = await sky();
    expect(s.friends).toBe(0);
    expect(s.silver).toMatchObject({ tier: 'friends', friends: 3, owned: false, stars: 0, points: 0 });
    expect((await call(env, 'PUT', '/v1/me/look', { token: u, body: { sky: 'silver' } })).status).toBe(403);

    await tree(2);
    await tree(40, 'team');              // a team tree is not the person's own friends
    await tree(40, 'personal', true);    // nor a deleted tree
    expect((await sky()).friends).toBe(2);
    await tree(12, 'personal', false, 'family');   // a second personal tree: the most guessed one counts
    s = await sky();
    expect([s.friends, s.silver.owned, s.gold.owned, s.diamond.owned]).toEqual([12, true, true, false]);
    expect(s.diamond).toMatchObject({ friends: 25, owned: false });

    const put = await call(env, 'PUT', '/v1/me/look', { token: u, body: { sky: 'gold' } });
    expect([put.status, put.json.look.sky]).toEqual([200, 'gold']);
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look.sky).toBe('gold');
    expect((await call(env, 'PUT', '/v1/me/look', { token: u, body: { sky: 'diamond' } })).status).toBe(403);
    // never for sale alone: the ledger refuses (checked in the ledger tests); here: no price
    expect(s.gold).toMatchObject({ stars: 0, points: 0 });
  });

  it('the profile answers while the ledger is down: paid looks fall back, free ones stay; the catalog needs the ledger', async () => {
    const u = await mkUser(env, 2);
    expect((await call(env, 'PUT', '/v1/me/look', { token: u, body: { theme: 'glass' } })).status).toBe(200);
    env.ledger.fail = true;
    const me = await call(env, 'GET', '/v1/me', { token: u });
    expect(me.status).toBe(200);
    expect(me.json.look).toEqual({ ...DEFAULTS, theme: 'glass' });
    const cat = await call(env, 'GET', '/v1/looks', { token: u });
    expect([cat.status, cat.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    const put = await call(env, 'PUT', '/v1/me/look', { token: u, body: { sky: 'moon' } });
    expect([put.status, put.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
  });

  it('another user cannot set or see somebody else\'s look, and money calls use the session user only', async () => {
    const a = await mkUser(env, 1); const b = await mkUser(env, 2);
    expect((await call(env, 'PUT', '/v1/me/look', { token: a, body: { theme: 'glass' } })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: b })).json.look).toEqual(DEFAULTS);
    expect((await call(env, 'GET', '/v1/me', { token: a })).json.look.theme).toBe('glass');
    const rows = (await env.admin`select id, look from core.users order by id`) as unknown as { id: number; look: unknown }[];
    expect(rows.find((x) => x.id === 2)!.look).toEqual({});
    expect(rows.find((x) => x.id === 1)!.look).toEqual({ theme: 'glass' });

    for (const [p, body] of [['/v1/me/look', { theme: 'glass', userId: 1 }], ['/v1/looks/invoice', { item: 'look_theme_aurora', userId: 1 }], ['/v1/looks/buy-with-points', { item: 'look_theme_aurora', userId: 1 }]] as const) {
      const r = await call(env, p === '/v1/me/look' ? 'PUT' : 'POST', p, { token: b, body });
      expect([r.status, r.json], p).toEqual([400, { error: 'INVALID_BODY' }]);
    }
    await call(env, 'POST', '/v1/looks/invoice', { token: b, body: { item: 'look_theme_aurora' } });
    await call(env, 'POST', '/v1/looks/buy-with-points', { token: b, body: { item: 'look_theme_aurora' } });
    expect(env.ledger.invoices.map((x) => x.userId)).toEqual([2]);
    expect(env.ledger.spends.map((x) => x.userId)).toEqual([2]);
  });

  it('Stars invoice for a look: the ledger gets the session user, the item and the person\'s language; errors map', async () => {
    const u = await mkUser(env, 2);
    await call(env, 'PUT', '/v1/me', { token: u, body: { languageCode: 'ru' } });
    const r = await call(env, 'POST', '/v1/looks/invoice', { token: u, body: { item: 'look_theme_clay' } });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ invoiceId: '11111111-2222-4333-8444-555555555555', link: 'https://t.me/$fake-look_theme_clay', stars: 35, expiresAt: '2030-01-01T00:00:00.000Z' });
    expect(env.ledger.invoices[0]).toMatchObject({ userId: 2, itemId: 'look_theme_clay', lang: 'ru' });

    const cases: [string, number, string][] = [
      ['LOOK_NOT_FOR_SALE', 400, 'LOOK_NOT_FOR_SALE'], ['UNKNOWN_ITEM', 404, 'UNKNOWN_ITEM'], ['ALREADY_OWNED', 409, 'ALREADY_OWNED'],
      ['TOO_MANY_OPEN_INVOICES', 429, 'TOO_MANY_OPEN_INVOICES'], ['TELEGRAM_INVOICE_FAILED', 502, 'PAYMENT_UNAVAILABLE'], ['SOMETHING_NEW', 502, 'PAYMENT_UNAVAILABLE'],
    ];
    for (const [code, status, error] of cases) {
      env.ledger.invoiceError = { status, code };
      const x = await call(env, 'POST', '/v1/looks/invoice', { token: u, body: { item: 'look_theme_clay' } });
      expect([x.status, x.json], code).toEqual([status, { error }]);
    }
    env.ledger.invoiceError = null; env.ledger.fail = true;
    const down = await call(env, 'POST', '/v1/looks/invoice', { token: u, body: { item: 'look_theme_clay' } });
    expect([down.status, down.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(down.text).not.toContain('secret-ish');
    for (const body of [{ item: 'pack_5' }, { item: 'look_theme_clay', extra: 1 }, {}, { item: 5 }]) {
      expect((await call(env, 'POST', '/v1/looks/invoice', { token: u, body })).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('buying a look with points: the ledger gets the session user, item and a stable key; errors map', async () => {
    const u = await mkUser(env, 2);
    const r = await call(env, 'POST', '/v1/looks/buy-with-points', { token: u, body: { item: 'look_theme_aurora' } });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ charged: 3, balance: 17, duplicate: false });
    expect(env.ledger.spends[0]).toMatchObject({ userId: 2, itemId: 'look_theme_aurora', idempotencyKey: 'look:2:look_theme_aurora' });
    await call(env, 'POST', '/v1/looks/buy-with-points', { token: u, body: { item: 'look_theme_aurora' } });
    expect(env.ledger.spends[1]!.idempotencyKey).toBe(env.ledger.spends[0]!.idempotencyKey);
    await call(env, 'POST', '/v1/looks/buy-with-points', { token: u, body: { item: LOOK_ALL_ITEM } });
    expect(env.ledger.spends[2]).toMatchObject({ userId: 2, itemId: LOOK_ALL_ITEM, idempotencyKey: 'look:2:look_all' });

    const cases: [string, number, string][] = [
      ['LOOK_NOT_FOR_SALE', 400, 'LOOK_NOT_FOR_SALE'], ['UNKNOWN_ITEM', 404, 'UNKNOWN_ITEM'], ['ALREADY_OWNED', 409, 'ALREADY_OWNED'],
      ['INSUFFICIENT_POINTS', 409, 'INSUFFICIENT_POINTS'], ['KEY_REUSED', 409, 'KEY_REUSED'], ['SOMETHING_NEW', 502, 'PAYMENT_UNAVAILABLE'],
    ];
    for (const [code, status, error] of cases) {
      env.ledger.spendError = { status, code };
      const x = await call(env, 'POST', '/v1/looks/buy-with-points', { token: u, body: { item: 'look_theme_aurora' } });
      expect([x.status, x.json], code).toEqual([status, { error }]);
    }
    env.ledger.spendError = null; env.ledger.fail = true;
    const down = await call(env, 'POST', '/v1/looks/buy-with-points', { token: u, body: { item: 'look_theme_aurora' } });
    expect([down.status, down.json]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }]);
    expect(down.text).not.toContain('secret-ish');
    for (const body of [{ item: 'abc' }, { item: 'look_theme_aurora', extra: 1 }, {}]) {
      expect((await call(env, 'POST', '/v1/looks/buy-with-points', { token: u, body })).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('parallel saves of different categories merge instead of overwriting each other', async () => {
    const u = await mkUser(env, 2);
    const results = await Promise.all([
      call(env, 'PUT', '/v1/me/look', { token: u, body: { theme: 'glass' } }),
      call(env, 'PUT', '/v1/me/look', { token: u, body: { sky: 'moon' } }),
      call(env, 'PUT', '/v1/me/look', { token: u, body: { star: 'classic' } }),
      call(env, 'PUT', '/v1/me/look', { token: u, body: { icons: 'line' } }),
    ]);
    for (const r of results) expect(r.status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: u })).json.look).toEqual({ theme: 'glass', sky: 'moon', star: 'classic', icons: 'line' });
  });
});
