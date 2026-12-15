import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HANDLERS, type HandlerCtx, type MaintenancePort } from '../src/scheduler.js';
import { httpLedgerCredit, payRewards, type LedgerCredit } from '../src/rewards.js';
import { mediaDir } from './helpers.js';

const row = (kind: string, user: number, ref: string, points: number) => ({ kind, user_id: user, ref, points, key: `${kind}:${user}:${ref}` });
function ctx(due: Record<string, unknown>[], credit?: LedgerCredit) {
  const marked: unknown[][] = []; const logs: string[] = [];
  const port: MaintenancePort = { tx: (s, fn) => fn((q, p) => port.query(s, q, p)), async query(_s, sql, params = []) {
    if (sql.includes('pending_rewards')) return due;
    if (sql.includes('mark_reward_paid')) marked.push(params);
    return [];
  } };
  const c: HandlerCtx = { port, sql: undefined as never, mediaDir: mediaDir(), log: (m) => logs.push(m), credit };
  return { c, marked, logs };
}

describe('paying achievement and marathon prizes through the ledger', () => {
  it('credits every owed prize with its key and reason, then marks it paid in core', async () => {
    const sent: unknown[] = [];
    const t = ctx([row('achievement', 1, 'gold_tree', 3), row('marathon', 2, '15', 20)], async (r) => { sent.push(r); return { duplicate: false }; });
    expect(await payRewards(t.c)).toEqual({ paid: 2, failed: 0, total: 2 });
    expect(sent).toEqual([
      { userId: 1, delta: 3, reason: 'achievement', ref: 'gold_tree', idempotencyKey: 'achievement:1:gold_tree' },
      { userId: 2, delta: 20, reason: 'daily_marathon', ref: '15', idempotencyKey: 'marathon:2:15' },
    ]);
    expect(t.marked).toEqual([['achievement', 1, 'gold_tree'], ['marathon', 2, '15']]);
  });
  it('ARCHA.51c: an unpaid daily gift or task is booked under its own reason, key and ref, then marked paid', async () => {
    const sent: unknown[] = [];
    const t = ctx([{ kind: 'daily_gift', user_id: 5, ref: '2026-12-15', points: 2, key: 'daily:gift:5:2026-12-15' }, { kind: 'daily_task', user_id: 5, ref: '2026-12-15:guess_1', points: 1, key: 'daily:task:5:2026-12-15:guess_1' }],
      async (r) => { sent.push(r); return { duplicate: false }; });
    expect(await payRewards(t.c)).toEqual({ paid: 2, failed: 0, total: 2 });
    expect(sent).toEqual([
      { userId: 5, delta: 2, reason: 'daily_gift', ref: '2026-12-15', idempotencyKey: 'daily:gift:5:2026-12-15' },
      { userId: 5, delta: 1, reason: 'daily_task', ref: '2026-12-15:guess_1', idempotencyKey: 'daily:task:5:2026-12-15:guess_1' },
    ]);
    expect(t.marked).toEqual([['daily_gift', 5, '2026-12-15'], ['daily_task', 5, '2026-12-15:guess_1']]);
  });
  it('a prize the ledger already booked (duplicate) is still marked paid, so a crash between the two steps heals itself', async () => {
    const t = ctx([row('achievement', 1, 'x', 1)], async () => ({ duplicate: true }));
    expect((await payRewards(t.c)).paid).toBe(1);
    expect(t.marked).toHaveLength(1);
  });
  it('one refused prize (earn limit) is left unmarked and logged without stopping the others', async () => {
    const t = ctx([row('marathon', 1, '5', 50), row('achievement', 2, 'y', 2)], async (r) => { if (r.userId === 1) throw new Error('ledger refused (HTTP 429 EARN_LIMIT)'); return { duplicate: false }; });
    expect(await payRewards(t.c)).toEqual({ paid: 1, failed: 1, total: 2 });
    expect(t.marked).toEqual([['achievement', 2, 'y']]);
    expect(t.logs[0]).toContain('EARN_LIMIT');
  });
  it('when nothing at all can be paid the schedule fails (visible in last_error); nothing owed is a quiet success', async () => {
    await expect(payRewards(ctx([row('achievement', 1, 'x', 1)], async () => { throw new Error('ledger down'); }).c)).rejects.toThrow('no reward could be paid');
    expect(await payRewards(ctx([], async () => ({ duplicate: false })).c)).toEqual({ paid: 0, failed: 0, total: 0 });
  });
  it('without a ledger connection it fails loudly instead of silently paying nothing', async () => {
    await expect(payRewards(ctx([row('achievement', 1, 'x', 1)]).c)).rejects.toThrow('INTERNAL_HMAC_KEY');
    expect(HANDLERS['ledger.pay_rewards']).toBeDefined();
  });
});

describe('the HTTP credit client', () => {
  it('signs ${timestamp}.${body} with the shared key and reads the duplicate flag', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ entryId: 1, balance: 3, duplicate: true })); }) as unknown as typeof fetch;
    const key = 'k'.repeat(40);
    const r = await httpLedgerCredit('http://ledger:8031', key, f, () => 1_800_000_000_000)({ userId: 1, delta: 3, reason: 'achievement', ref: 'a', idempotencyKey: 'ach:1:a' });
    expect(r).toEqual({ duplicate: true });
    expect(seen!.url).toBe('http://ledger:8031/v1/entries');
    const h = seen!.init.headers as Record<string, string>;
    expect(h['x-internal-timestamp']).toBe('1800000000');
    expect(h['x-internal-signature']).toBe(createHmac('sha256', key).update(`1800000000.${seen!.init.body as string}`).digest('hex'));
  });
  it('an error answer throws with the status and the error code only', async () => {
    const f = (async () => new Response(JSON.stringify({ error: 'EARN_LIMIT', secret: 'x' }), { status: 429 })) as unknown as typeof fetch;
    const e = await httpLedgerCredit('http://l', 'k'.repeat(40), f)({ userId: 1, delta: 1, reason: 'achievement', ref: 'a', idempotencyKey: 'k1' }).catch((x) => x as Error);
    expect((e as Error).message).toBe('ledger refused (HTTP 429 EARN_LIMIT)');
  });
});
