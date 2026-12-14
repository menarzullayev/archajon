// Parallel delivery against the real ledger service and the real database (Telegram faked): the money paths must stay idempotent.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, inject } from 'vitest';
import { POINT_PACKS, parseKeyRing } from '@archajon/shared';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { httpLedger } from '../src/http-ports.js';
import { pgSupport } from '../src/support.js';
import { t } from '../src/i18n.js';
import { HMAC_KEY, U, setup, uid } from './helpers.js';

const lsql = postgres(inject('ledgerUrl'), { max: 30, onnotice: () => {} });
const ledgerApp = createLedgerApp({ sql: lsql, hmacKey: HMAC_KEY, telegram: { refundStarPayment: async () => {}, setSubscriptionCanceled: async () => {}, createInvoiceLink: async () => 'https://t.me/$x' } as never });
let down = false;
const toLedger = (async (url: string | URL | Request, init?: RequestInit) => {
  if (down) throw new Error('ledger down');
  return ledgerApp.request(new URL(String(url)).pathname, init);
}) as typeof fetch;
const real = setup({ ledger: httpLedger('http://ledger.test', HMAC_KEY, toLedger) as never });
const fake = setup();
const support = pgSupport(fake.sql, parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } })));
afterAll(async () => { await real.sql.end(); await fake.sql.end(); await lsql.end(); });
beforeEach(() => { down = false; real.tg.preCheckout.length = 0; real.tg.sent.length = 0; fake.ledger.paidCalls.length = 0; });

const PACK = POINT_PACKS.find((p) => p.id === 'pack_10')!;
const payload = (userId: number) => JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId });
const user = () => ({ ...U, id: uid() });
const balance = async (id: number) => Number((await lsql`select balance from ledger.accounts where user_id = ${id}`)[0]?.balance ?? 0);
const entries = async (id: number) => Number((await lsql`select count(*) as n from ledger.entries where user_id = ${id}`)[0]!.n);
const pay = (from: typeof U, charge: string, total = PACK.stars, updateId = uid()) => ({
  update_id: updateId, message: { message_id: 1, date: 1, chat: { id: from.id, type: 'private', first_name: 'A' }, from,
    successful_payment: { currency: 'XTR', total_amount: total, invoice_payload: payload(from.id), telegram_payment_charge_id: charge } },
});
const pre = (from: typeof U, total: number) => ({ update_id: uid(), pre_checkout_query: { id: `pq${uid()}`, from, currency: 'XTR', total_amount: total, invoice_payload: payload(from.id) } });

describe('successful_payment under parallel and duplicate delivery', () => {
  it('50 parallel deliveries of the SAME update reach the ledger once', async () => {
    const me = user();
    const u = pay(me, `stxn_same_${me.id}`);
    await Promise.all(Array.from({ length: 50 }, () => fake.deliver(u)));
    expect(fake.ledger.paidCalls).toHaveLength(1);
  });
  it('the same charge in 25 different updates at once is credited exactly once by the real ledger', async () => {
    const me = user();
    const charge = `stxn_dup_${me.id}`;
    await Promise.all(Array.from({ length: 25 }, () => real.deliver(pay(me, charge))));
    expect(await balance(me.id)).toBe(PACK.points);
    expect(await entries(me.id)).toBe(1);
    expect(Number((await lsql`select count(*) as n from ledger.stars_payments where user_id = ${me.id}`)[0]!.n)).toBe(1);
  });
  it('20 different charges of one user at once are each credited exactly once', async () => {
    const me = user();
    await Promise.all(Array.from({ length: 20 }, (_, i) => real.deliver(pay(me, `stxn_many_${me.id}_${i}`))));
    expect(await balance(me.id)).toBe(20 * PACK.points);
    expect(await entries(me.id)).toBe(20);
  });
  it('a delivery that races with a ledger outage is retried and still credited once', async () => {
    const me = user();
    const ok = real.deliver(pay(me, `stxn_flap_${me.id}`));
    down = true; setTimeout(() => { down = false; }, 1);
    await ok;
    await real.deliver(pay(me, `stxn_flap_${me.id}`));
    expect(await balance(me.id)).toBe(PACK.points);
    expect(await entries(me.id)).toBe(1);
  });
});

describe('pre_checkout under parallel load', () => {
  it('40 parallel queries, half with the wrong price: exactly the right ones are accepted and every query is answered once', async () => {
    const me = user();
    const ups = Array.from({ length: 40 }, (_, i) => pre(me, i % 2 === 0 ? PACK.stars : PACK.stars + 1 + i));
    await Promise.all(ups.map((u) => real.deliver(u)));
    expect(real.tg.preCheckout).toHaveLength(40);
    expect(new Set(real.tg.preCheckout.map((a) => a.id)).size).toBe(40);
    for (const u of ups) {
      const a = real.tg.preCheckout.find((x) => x.id === u.pre_checkout_query.id)!;
      expect(a.ok, `price ${u.pre_checkout_query.total_amount}`).toBe(u.pre_checkout_query.total_amount === PACK.stars);
    }
  });
  it('a ledger outage during 30 parallel queries refuses all of them safely (none left hanging, none accepted)', async () => {
    down = true;
    const me = user();
    await Promise.all(Array.from({ length: 30 }, () => real.deliver(pre(me, PACK.stars))));
    expect(real.tg.preCheckout).toHaveLength(30);
    expect(real.tg.preCheckout.every((a) => !a.ok && a.error === t('en', 'preCheckoutError'))).toBe(true);
  });
});

describe('rate limit of support intake under parallel load', () => {
  it('20 parallel submissions of one user store exactly 5; a different user is not affected', async () => {
    const a = uid(), b = uid();
    await fake.sql`delete from bot.rate_limit_counters`;
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => support.submit(a, `problem ${i}`)));
    expect(results.filter((r) => r !== null)).toHaveLength(5);
    expect(results.filter((r) => r === null)).toHaveLength(15);
    expect(Number((await fake.sql`select count(*) as n from bot.support_messages m join bot.support_tickets k on k.id = m.ticket_id where k.user_id = ${a}`)[0]!.n)).toBe(5);
    expect(await support.submit(b, 'my own problem')).not.toBeNull();
  });
});
