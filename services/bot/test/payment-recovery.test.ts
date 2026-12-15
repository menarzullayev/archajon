import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, inject, vi } from 'vitest';
import { POINT_PACKS } from '@archajon/shared';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { replayPaid } from '../scripts/replay-paid.js';
import { HMAC_KEY, U, setup, uid } from './helpers.js';

const lsql = postgres(inject('ledgerUrl'), { max: 5, onnotice: () => {} });
const ledgerApp = createLedgerApp({ sql: lsql, hmacKey: HMAC_KEY, telegram: { refundStarPayment: async () => {}, setSubscriptionCanceled: async () => {}, createInvoiceLink: async () => 'https://t.me/$x' } as never });
const viaApp = (async (url: string | URL | Request, init?: RequestInit) => ledgerApp.request(new URL(String(url)).pathname, init)) as typeof fetch;
// the payment queue itself is down here: the old path (log line + replay-paid) is the last resort
const brokenQueue = new Proxy({}, { get: () => async () => { throw new Error('queue down'); } }) as never;
const h = setup({ payRetryDelaysMs: [0], payQueue: brokenQueue });
afterAll(async () => { await h.sql.end(); await lsql.end(); });
beforeEach(() => { h.ledger.paidCalls.length = 0; h.tg.sent.length = 0; });

const PACK = POINT_PACKS.find((p) => p.id === 'pack_10')!;

describe('a payment the ledger could not take (and the queue is down too)', () => {
  it('is logged with everything needed to replay it, the replay credits it once, and the log never holds the bot token', async () => {
    const me = { ...U, id: uid() };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.ledger.failPaid = 99;
    const payload = JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId: me.id });
    await h.deliver({ update_id: uid(), message: { message_id: 1, date: 1, chat: { id: me.id, type: 'private', first_name: 'A' }, from: me,
      successful_payment: { currency: 'XTR', total_amount: PACK.stars, invoice_payload: payload, telegram_payment_charge_id: `stxn_lost_${me.id}`, provider_payment_charge_id: 'prov_1' } } });
    h.ledger.failPaid = 0;
    const line = err.mock.calls.map((c) => c.map(String).join(' ')).find((l) => l.includes('replay with scripts/replay-paid.ts'))!;
    err.mockRestore();
    expect(line).toBeDefined();
    expect(line).not.toContain('123:test-token');
    const json = line.slice(line.indexOf('{'));
    expect(JSON.parse(json)).toEqual({ userId: me.id, telegramChargeId: `stxn_lost_${me.id}`, providerChargeId: 'prov_1', invoicePayload: payload, totalAmount: PACK.stars });
    // the operator replays it: credited once, and a second replay changes nothing
    expect(await replayPaid(json, { key: HMAC_KEY, ledgerUrl: 'http://ledger.test', fetchImpl: viaApp })).toEqual(expect.objectContaining({ duplicate: false }));
    expect(await replayPaid(json, { key: HMAC_KEY, ledgerUrl: 'http://ledger.test', fetchImpl: viaApp })).toEqual(expect.objectContaining({ duplicate: true }));
    expect(Number((await lsql`select balance from ledger.accounts where user_id = ${me.id}`)[0]!.balance)).toBe(PACK.points);
  });
  it('the replay tool refuses garbage and a wrong key without sending anything credited', async () => {
    await expect(replayPaid('{"userId":-1}', { key: HMAC_KEY, ledgerUrl: 'http://ledger.test', fetchImpl: viaApp })).rejects.toThrow();
    const me = uid();
    const body = JSON.stringify({ userId: me, telegramChargeId: `stxn_wrongkey_${me}`, invoicePayload: JSON.stringify({ v: 1, kind: 'points_pack', itemId: PACK.id, userId: me }), totalAmount: PACK.stars });
    await expect(replayPaid(body, { key: 'x'.repeat(40), ledgerUrl: 'http://ledger.test', fetchImpl: viaApp })).rejects.toThrow(/401/);
    expect((await lsql`select 1 from ledger.accounts where user_id = ${me}`).length).toBe(0);
  });
  it('run as a command without its key or argument it prints usage and exits 2 (nothing is sent)', () => {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, '../scripts/replay-paid.ts')], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '' } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage');
  });
});
