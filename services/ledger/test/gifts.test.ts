import { afterAll, describe, expect, it } from 'vitest';
import { admin, balanceOf, call, count, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
const seed = (u: number, n: number, k = `seed-${u}-${n}`) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: k });
const make = (from: number, amount: number, key: string) => post('/v1/gifts', { fromUserId: from, amount, idempotencyKey: key });
const claim = (code: string, userId: number) => post(`/v1/gifts/${code}/claim`, { userId });
const info = (code: string) => call('GET', `/v1/gifts/${code}`);

describe('gift links (decision 92 A)', () => {
  it('creation holds the points at once; the same key is the same link, held once', async () => {
    const a = uid(); await seed(a, 30);
    const r = await make(a, 12, `gift-${a}-1`);
    expect(r.status).toBe(200);
    expect(r.json.code).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(r.json).toMatchObject({ balance: 18, duplicate: false });
    expect(await balanceOf(a)).toBe(18);
    const again = await make(a, 12, `gift-${a}-1`);
    expect(again.json).toMatchObject({ code: r.json.code, balance: 18, duplicate: true });
    expect(await balanceOf(a)).toBe(18);
    expect(await count(sql`select count(*) n from ledger.gift_links where from_user = ${a}`)).toBe(1);
  });

  it('a link is claimed once by someone else: the points go to the claimer, a repeat by the same claimer is a duplicate', async () => {
    const a = uid(), b = uid(); await seed(a, 20);
    const { code } = (await make(a, 8, `gift-${a}-claim`)).json;
    expect(await claim(code, b)).toMatchObject({ status: 200, json: { amount: 8, balance: 8, duplicate: false } });
    expect(await balanceOf(b)).toBe(8);
    expect((await claim(code, b)).json).toMatchObject({ amount: 8, balance: 8, duplicate: true });
    expect(await balanceOf(b)).toBe(8);
    expect((await info(code)).json).toMatchObject({ amount: 8, status: 'claimed' });
  });

  it('DOUBLE CLAIM: a second person cannot take a claimed link, and nothing moves for them', async () => {
    const a = uid(), b = uid(), c = uid(); await seed(a, 20);
    const { code } = (await make(a, 5, `gift-${a}-double`)).json;
    expect((await claim(code, b)).status).toBe(200);
    const late = await claim(code, c);
    expect(late.status).toBe(409);
    expect(late.json).toEqual({ error: 'GIFT_CLAIMED' });
    expect(await balanceOf(c)).toBe(0);
    expect(await balanceOf(b)).toBe(5);
  });

  it('SELF CLAIM: the sender cannot claim their own link; the points stay held', async () => {
    const a = uid(); await seed(a, 20);
    const { code } = (await make(a, 5, `gift-${a}-self`)).json;
    expect((await claim(code, a)).json).toEqual({ error: 'GIFT_SELF' });
    expect(await balanceOf(a)).toBe(15);
    expect((await info(code)).json).toMatchObject({ status: 'open' });
  });

  it('EXPIRED: an unclaimed link past its time cannot be claimed; the sweeper returns the points to the sender once', async () => {
    const a = uid(), b = uid(); await seed(a, 20);
    const { code } = (await make(a, 7, `gift-${a}-exp`)).json;
    await admin`update ledger.gift_links set expires_at = now() - interval '1 minute' where code = ${code}`;
    expect((await info(code)).json).toMatchObject({ status: 'expired' });
    const late = await claim(code, b);
    expect(late.status).toBe(410);
    expect(late.json).toEqual({ error: 'GIFT_EXPIRED' });
    expect(await balanceOf(b)).toBe(0);
    expect(await balanceOf(a)).toBe(13);
    const swept = await sql`select ledger.expire_gift_links(100) as n`;
    expect(Number(swept[0]?.n)).toBeGreaterThanOrEqual(1);
    expect(await balanceOf(a)).toBe(20);
    await sql`select ledger.expire_gift_links(100)`;
    expect(await balanceOf(a)).toBe(20);
    expect(await count(sql`select count(*) n from ledger.entries where reason = 'gift_refund' and ref = ${code}`)).toBe(1);
  });

  it('INSUFFICIENT: a link above the balance is refused and nothing is held', async () => {
    const a = uid(); await seed(a, 5);
    const r = await make(a, 6, `gift-${a}-poor`);
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    expect(await balanceOf(a)).toBe(5);
    expect(await count(sql`select count(*) n from ledger.gift_links where from_user = ${a}`)).toBe(0);
  });

  it('OVER THE LIMIT: gifts and direct transfers share the 50 points a day per sender', async () => {
    const a = uid(), b = uid(); await seed(a, 100);
    expect((await make(a, 40, `gift-${a}-l1`)).status).toBe(200);
    expect((await make(a, 11, `gift-${a}-l2`)).json).toEqual({ error: 'TRANSFER_DAILY_LIMIT' });
    expect((await post('/v1/transfers', { fromUserId: a, toUserId: b, amount: 11, idempotencyKey: `tr-${a}-l3` })).json).toEqual({ error: 'TRANSFER_DAILY_LIMIT' });
    expect((await make(a, 10, `gift-${a}-l4`)).status).toBe(200);
    expect(await balanceOf(a)).toBe(50);
  });

  it('bad input and unknown codes are refused without touching points', async () => {
    const a = uid(); await seed(a, 10);
    for (const bad of [{ amount: 0 }, { amount: 51 }, { amount: 1.5 }, { idempotencyKey: 'short' }, { extra: 1 }]) expect((await post('/v1/gifts', { fromUserId: a, amount: 1, idempotencyKey: `gift-${a}-bad`, ...bad })).status).toBe(400);
    expect((await info('NoSuchCode00')).status).toBe(404);
    expect((await info('bad')).status).toBe(404);
    expect((await claim('NoSuchCode00', uid())).json).toEqual({ error: 'GIFT_NOT_FOUND' });
    expect(await balanceOf(a)).toBe(10);
  });

  it('RACE: five people claim one link at once; exactly one gets the points', async () => {
    const a = uid(); await seed(a, 20);
    const { code } = (await make(a, 9, `gift-${a}-race`)).json;
    const takers = Array.from({ length: 5 }, () => uid());
    const rs = await Promise.all(takers.map((t) => claim(code, t)));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(4);
    const got = await Promise.all(takers.map((t) => balanceOf(t)));
    expect(got.reduce((s, x) => s + x, 0)).toBe(9);
    expect(await balanceOf(a)).toBe(11);
  });

  it('RACE: the same creation key sent twice at once makes one link and holds once', async () => {
    const a = uid(); await seed(a, 30);
    const rs = await Promise.all([make(a, 4, `gift-${a}-same`), make(a, 4, `gift-${a}-same`)]);
    expect(new Set(rs.map((r) => r.json.code)).size).toBe(1);
    expect(await balanceOf(a)).toBe(26);
  });
});
