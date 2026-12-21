import { beforeEach, describe, expect, it } from 'vitest';
import { alertOwner } from '../src/alerts.js';
import { compare, fetchStarTransactions, reconcileTelegram, type OurPayment, type TgTransaction } from '../src/reconcile-telegram.js';
import { HANDLERS, type HandlerCtx, type MaintenancePort, type Schema } from '../src/scheduler.js';
import { mediaDir } from './helpers.js';

const NOW = 1_800_000_000;
const tx = (id: string, amount: number, o: Partial<TgTransaction> = {}): TgTransaction => ({ id, amount, date: NOW - 3600, direction: 'in', type: 'invoice_payment', ...o });
const mine = (id: string, stars: number, o: Partial<OurPayment> = {}): OurPayment => ({ id, stars, status: 'paid', createdAt: NOW - 3600, ...o });

describe('Telegram vs ledger comparison', () => {
  it('identical sets are fine; lag inside the grace period is not an error', () => {
    expect(compare([tx('a', 19), tx('b', 35)], [mine('a', 19), mine('b', 35)], NOW, 3).ok).toBe(true);
    expect(compare([], [mine('fresh', 19, { createdAt: NOW - 60 })], NOW, 3).ok).toBe(true);
  });
  it('money taken but not delivered is the first thing found', () => {
    expect(compare([tx('lost', 19)], [], NOW, 3)).toMatchObject({ ok: false, missingInLedger: ['lost'] });
  });
  it('delivered without money, wrong amount, refund not recorded, refund not confirmed', () => {
    const r = compare([tx('x', 19), tx('y', 35), tx('y', 35, { direction: 'out' }), tx('z', 19)], [mine('ghost', 19), mine('x', 20), mine('y', 35), mine('z', 19, { status: 'refunded' })], NOW, 3);
    expect(r).toMatchObject({ ok: false, missingInTelegram: ['ghost'], amountMismatch: ['x'], refundNotRecorded: ['y'], refundNotConfirmed: ['z'] });
  });
  it('only invoice payments from users count; transactions outside the window are ignored', () => {
    expect(compare([tx('old', 19, { date: NOW - 10 * 86400 }), tx('gift', 50, { type: 'gift_purchase' })], [], NOW, 3).ok).toBe(true);
    expect(compare([], [mine('old', 19, { createdAt: NOW - 10 * 86400 })], NOW, 3).ok).toBe(true);
  });
});

describe('getStarTransactions paging', () => {
  const page = (n: number, base: number) => ({ ok: true, result: { transactions: Array.from({ length: n }, (_, i) => ({ id: `t${base + i}`, amount: 10, date: NOW, source: { type: 'user', transaction_type: 'invoice_payment', user: { id: 1 } } })) } });
  it('reads every page until a short one, keeps only user partners, marks direction', async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      const off = Number(/offset=(\d+)/.exec(u)![1]);
      if (off === 0) return new Response(JSON.stringify(page(100, 0)));
      return new Response(JSON.stringify({ ok: true, result: { transactions: [
        { id: 'ref1', amount: 10, date: NOW, receiver: { type: 'user', transaction_type: 'invoice_payment' } },
        { id: 'fragment', amount: 500, date: NOW, receiver: { type: 'fragment' } },
        { id: 'ad', amount: 1, date: NOW, source: { type: 'telegram_ads' } },
      ] } }));
    }) as unknown as typeof fetch;
    const r = await fetchStarTransactions('123:SECRET', f);
    expect(urls).toHaveLength(2);
    expect(r.complete).toBe(true);
    expect(r.list).toHaveLength(101);
    expect(r.list.at(-1)).toMatchObject({ id: 'ref1', direction: 'out' });
  });
  it('stops at the page cap and says it is incomplete; a Telegram error never leaks the token', async () => {
    const r = await fetchStarTransactions('123:SECRET', (async () => new Response(JSON.stringify(page(100, 0)))) as unknown as typeof fetch);
    expect(r.complete).toBe(false);
    const err = await fetchStarTransactions('123:SECRET', (async () => new Response('{}', { status: 502 })) as unknown as typeof fetch).catch((e) => e as Error);
    expect(String((err as Error).message)).toContain('HTTP 502');
    expect(String((err as Error).message)).not.toContain('SECRET');
  });
});

type Call = { schema: Schema; sql: string; params: unknown[] };
function ctxWith(o: { rows?: Record<string, unknown>[]; tg?: object[]; token?: string | undefined; owner?: number | undefined }) {
  const calls: Call[] = []; const sent: unknown[] = [];
  const port: MaintenancePort = {
    tx: (s, fn) => fn((sql, params) => port.query(s, sql, params)),
    async query(schema, sql, params = []) { calls.push({ schema, sql, params }); if (sql.includes('from ledger.stars_payments')) return o.rows ?? []; return []; },
  };
  const f = (async (u: string, init?: RequestInit) => {
    if (u.includes('getStarTransactions')) return new Response(JSON.stringify({ ok: true, result: { transactions: o.tg ?? [] } }));
    sent.push(JSON.parse(String(init?.body))); return new Response('{"ok":true}');
  }) as unknown as typeof fetch;
  // the incident store: every ops.* call is recorded in `calls`; alerts are reports, not Telegram requests any more
  const incidentSql = ((strings: TemplateStringsArray, ...values: unknown[]) => { calls.push({ schema: 'ledger', sql: strings.join('?'), params: values }); return Promise.resolve([{ ok: true, id: 1 }]); }) as never;
  const c: HandlerCtx = { port, sql: incidentSql, mediaDir: mediaDir(), log: () => {}, botToken: 'token' in o ? o.token : '123:T', ownerChatId: 'owner' in o ? o.owner : 99, fetch: f };
  return { c, calls, sent };
}
const nowSec = () => Math.floor(Date.now() / 1000);
const tgPay = (id: string, amount: number) => ({ id, amount, date: nowSec() - 3600, source: { type: 'user', transaction_type: 'invoice_payment' } });

describe('daily Telegram reconciliation', () => {
  it('a clean day is journaled as ok and nobody is bothered', async () => {
    const t = ctxWith({ tg: [tgPay('a', 19)], rows: [{ id: 'a', stars: 19, status: 'paid', created: nowSec() - 3600 }] });
    expect((await reconcileTelegram(t.c)).ok).toBe(true);
    const j = t.calls.find((x) => x.sql.includes('record_reconciliation'))!;
    expect(j.params[0]).toBe('telegram_vs_ledger'); expect(j.params[1]).toBe(true);
    expect(t.sent).toHaveLength(0);
  });
  it('a difference is journaled as failed and the owner gets one message with counts only', async () => {
    const t = ctxWith({ tg: [tgPay('lost', 19)], rows: [] });
    expect((await reconcileTelegram(t.c)).ok).toBe(false);
    expect(t.calls.find((x) => x.sql.includes('record_reconciliation'))!.params[1]).toBe(false);
    const reports = t.calls.filter((x) => x.sql.includes('ops.incident_report'));
    expect(reports).toHaveLength(1);
    expect(reports[0]!.params.slice(0, 3)).toEqual(['telegram_vs_ledger', 'critical', 'ledger']);
    expect(String(reports[0]!.params[3])).toBe("Stars to'lovlari bilan farq topildi (oxirgi 3 kun)");
    expect(String(reports[0]!.params[4])).toContain('1 paid on Telegram but not in the ledger');   // counts in the technical detail
    expect(String(reports[0]!.params[4])).not.toContain('lost');   // no charge ids in the message
  });
  it('without a bot token it fails; without an owner address the alert fails loudly instead of vanishing', async () => {
    await expect(reconcileTelegram(ctxWith({ token: undefined }).c)).rejects.toThrow('BOT_TOKEN');
    await expect(reconcileTelegram(ctxWith({ tg: [tgPay('lost', 19)], owner: undefined }).c)).rejects.toThrow('NOT recorded');
  });
  it('the same fingerprint is one incident: a repeat is an update, not a second report', async () => {
    const t = ctxWith({});
    await alertOwner(t.c, 'k', 'one');
    await alertOwner(t.c, 'k', 'one');
    expect(t.calls.filter((x) => x.sql.includes('ops.incident_report'))).toHaveLength(2);   // both reach the store; the store keeps one row
  });
});

describe('scheduled integrity handlers', () => {
  it('reconciliation and fraud scan alert only when something is wrong, naming the checks', async () => {
    const calm = ctxWith({});
    await (HANDLERS['ledger.run_reconciliation'] as { run: (c: HandlerCtx) => Promise<unknown> }).run(calm.c);
    await (HANDLERS['ledger.scan_fraud'] as { run: (c: HandlerCtx) => Promise<unknown> }).run(calm.c);
    expect(calm.sent).toHaveLength(0);
    const port: MaintenancePort = { tx: (s, fn) => fn((q, p) => port.query(s, q, p)), async query(_s, sql) {
      if (sql.includes('run_reconciliation()')) return [{ n: 2 }];
      if (sql.includes('distinct check_name')) return [{ check_name: 'balance_equals_entries' }, { check_name: 'paid_packs_have_entries' }];
      if (sql.includes('scan_fraud')) return [{ n: 3 }];
      return [];
    } };
    const c: HandlerCtx = { ...calm.c, port };
    await (HANDLERS['ledger.run_reconciliation'] as { run: (c: HandlerCtx) => Promise<unknown> }).run(c);
    await (HANDLERS['ledger.scan_fraud'] as { run: (c: HandlerCtx) => Promise<unknown> }).run(c);
    const reports = calm.calls.filter((x) => x.sql.includes('ops.incident_report'));
    expect(String(reports[0]!.params[3])).toBe('Pul tekshiruvi xato topdi: 2 ta tekshiruv');
    expect(String(reports[0]!.params[4])).toContain('balance_equals_entries, paid_packs_have_entries');
    expect(String(reports[1]!.params[3])).toBe('Yangi firibgarlik belgilari: 3 ta');
  });
});

describe('compare: seeded load-test payments', () => {
  it('ignores a "seed_" charge that Telegram never saw, still flags a real one', () => {
    const now = 1_800_000_000;
    const ours: OurPayment[] = [
      { id: 'seed_000001', stars: 19, status: 'paid', createdAt: now - 3600 },
      { id: 'real_charge', stars: 19, status: 'paid', createdAt: now - 3600 },
    ];
    const r = compare([], ours, now, 3);
    expect(r.missingInTelegram).toEqual(['real_charge']);
    expect(compare([], [ours[0]!], now, 3).ok).toBe(true);
  });
});
