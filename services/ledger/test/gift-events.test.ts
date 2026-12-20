// decision 102 B: what the ledger tells the rest of the system about a gift link (the worker turns it into the sender's push).
import { afterAll, describe, expect, it } from 'vitest';
import { admin, balanceOf, call, post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); await admin.end(); });
const seed = (u: number, n: number) => post('/v1/entries', { userId: u, delta: n, reason: 'admin_adjust', idempotencyKey: `seed-${u}-${n}-${uid()}` });
const make = (from: number, amount: number, key: string) => post('/v1/gifts', { fromUserId: from, amount, idempotencyKey: key });
const claim = (code: string, userId: number) => post(`/v1/gifts/${code}/claim`, { userId });
const info = (code: string) => call('GET', `/v1/gifts/${code}`);
const eventsFor = (code: string, topic: string) => sql`select topic, payload from ledger.outbox where topic = ${topic} and payload->>'code' = ${code} order by id`;

describe('gift link events (decision 102 B)', () => {
  it('a claim writes ONE gift_link.claimed.v1 for the sender, naming no claimer; a repeat claim writes nothing new', async () => {
    const a = uid(), b = uid(); await seed(a, 20);
    const { code } = (await make(a, 8, `ev-${a}-claim`)).json;
    expect((await claim(code, b)).status).toBe(200);
    expect((await claim(code, b)).json).toMatchObject({ duplicate: true });
    const rows = await eventsFor(code, 'gift_link.claimed.v1');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toEqual({ code, fromUserId: a, amount: 8 });
    expect(JSON.stringify(rows[0]!.payload)).not.toContain(String(b));   // privacy: the claimer is never in the event
  });

  it('a second person who is refused writes no claim event (nothing moved, nothing to tell)', async () => {
    const a = uid(), b = uid(), c = uid(); await seed(a, 20);
    const { code } = (await make(a, 5, `ev-${a}-refused`)).json;
    await claim(code, b);
    expect((await claim(code, c)).status).toBe(409);
    expect(await eventsFor(code, 'gift_link.claimed.v1')).toHaveLength(1);
    expect(await balanceOf(c)).toBe(0);
  });

  it('a link that is never claimed writes ONE gift_link.refunded.v1 when the sweeper returns the points, and the sweeper again writes nothing', async () => {
    const a = uid(); await seed(a, 20);
    const { code } = (await make(a, 6, `ev-${a}-expire`)).json;
    await admin`update ledger.gift_links set expires_at = now() - interval '1 minute' where code = ${code}`;
    await sql`select ledger.expire_gift_links(100)`;
    await sql`select ledger.expire_gift_links(100)`;
    const rows = await eventsFor(code, 'gift_link.refunded.v1');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toEqual({ code, fromUserId: a, amount: 6 });
    expect(await balanceOf(a)).toBe(20);
    expect(await eventsFor(code, 'gift_link.claimed.v1')).toHaveLength(0);
  });

  it('a claimed link is never refunded: no refund event, the claimer keeps the points', async () => {
    const a = uid(), b = uid(); await seed(a, 20);
    const { code } = (await make(a, 4, `ev-${a}-claimed-first`)).json;
    await claim(code, b);
    await admin`update ledger.gift_links set expires_at = now() - interval '1 minute' where code = ${code}`;
    await sql`select ledger.expire_gift_links(100)`;
    expect(await eventsFor(code, 'gift_link.refunded.v1')).toHaveLength(0);
    expect(await balanceOf(b)).toBe(4);
  });

  it('GET /v1/gifts/:code tells the bot who sent it and who took it (ids only), for the friend\'s own/taken/expired texts', async () => {
    const a = uid(), b = uid(); await seed(a, 20);
    const { code } = (await make(a, 3, `ev-${a}-info`)).json;
    expect((await info(code)).json).toMatchObject({ amount: 3, status: 'open', fromUserId: a, toUserId: null });
    await claim(code, b);
    expect((await info(code)).json).toMatchObject({ status: 'claimed', fromUserId: a, toUserId: b });
  });
});
