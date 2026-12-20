// Decision 47: an unexpected ledger error (the bare 500) is recorded for the owner's grouped digest; the expected, mapped outcomes are not.
import { createHmac } from 'node:crypto';
import type { Sql } from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LEDGER_ERRORS } from '@archajon/shared';
import { flushErrorDigest, initErrorDigest, resetErrorDigests } from '@archajon/shared/error-digest';
import { createApp } from '../src/app.js';
import { telegramOwnerAlert } from '../src/owner-alert.js';
import { KEY, tg } from './helpers.js';

let thrown: unknown;
/** a database that fails every query with `thrown` */
const sql = ((): never => { throw thrown; }) as unknown as Sql;
const app = createApp({ sql, hmacKey: KEY, telegram: tg });
const sent: string[] = [];
beforeEach(() => { sent.length = 0; initErrorDigest('ledger', { send: async (t) => { sent.push(t); } }); });
afterEach(() => resetErrorDigests());

async function get(path: string) {
  const ts = Math.floor(Date.now() / 1000);
  const res = await app.request(path, { headers: { 'x-internal-timestamp': String(ts), 'x-internal-signature': createHmac('sha256', KEY).update(`${ts}.`).digest('hex') } });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const digest = async () => { await flushErrorDigest('ledger'); return sent.join('\n'); };

describe('ledger errors reach the digest (decision 47)', () => {
  it('an unexpected error is answered INTERNAL and recorded by class, SQLSTATE and route PATTERN, with no id or message', async () => {
    thrown = Object.assign(new Error('user 5550001112 token 123456789:AAH-SECRET-token_VALUE'), { name: 'PostgresError', code: '57P01' });
    expect(await get('/v1/balance/5550001112')).toEqual({ status: 500, json: { error: 'INTERNAL' } });
    thrown = new TypeError('Cannot read properties of undefined (reading "userId")');
    expect((await get('/v1/balance/42')).status).toBe(500);
    const text = await digest();
    expect(text).toContain('Errors in ledger: 2 in');
    expect(text).toContain('PostgresError/57P01 @ GET /v1/balance/:userId × 1');
    expect(text).toContain('TypeError @ GET /v1/balance/:userId × 1');
    for (const leak of ['5550001112', '123456789', 'SECRET', 'userId"', 'Cannot read']) expect(text, leak).not.toContain(leak);
  });

  it('the expected outcomes (a mapped Postgres code: 409, 429, 404, ...) are NOT recorded', async () => {
    for (const [code, status] of [[LEDGER_ERRORS.INSUFFICIENT_POINTS, 409], [LEDGER_ERRORS.EARN_LIMIT, 429], [LEDGER_ERRORS.PROMO_INVALID, 404], [LEDGER_ERRORS.TRANSFER_SELF, 422]] as const) {
      thrown = Object.assign(new Error('expected'), { code });
      expect((await get('/v1/balance/1')).status, code).toBe(status);
    }
    expect((await get('/v1/balance/1')).status).toBe(422);
    expect(await digest()).toBe('');
    expect(sent).toEqual([]);
  });

  it('a rejected signature (401) is not an error either', async () => {
    const res = await app.request('/v1/balance/1');
    expect(res.status).toBe(401);
    expect(await digest()).toBe('');
  });
});

describe('telegramOwnerAlert', () => {
  const TOKEN = '123456:SECRET-TOKEN-VALUE';
  it('posts one sendMessage to the owner chat and never leaks the token in an error', async () => {
    const calls: { url: string; body: { chat_id: number; text: string } }[] = [];
    const ok = (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response('{}'); }) as unknown as typeof fetch;
    await telegramOwnerAlert(TOKEN, 77, ok)('Errors in ledger: 1');
    expect(calls).toEqual([{ url: `https://api.telegram.org/bot${TOKEN}/sendMessage`, body: { chat_id: 77, text: '⚠️ Archajon: Errors in ledger: 1' } }]);
    const down = (async () => { throw new Error(`ECONNRESET https://api.telegram.org/bot${TOKEN}/sendMessage`); }) as unknown as typeof fetch;
    const e1 = await telegramOwnerAlert(TOKEN, 77, down)('x').catch((e: Error) => e);
    const e2 = await telegramOwnerAlert(TOKEN, 77, (async () => new Response('{}', { status: 500 })) as unknown as typeof fetch)('x').catch((e: Error) => e);
    expect([(e1 as Error).message, (e2 as Error).message]).toEqual(['telegram request failed', 'owner alert failed (HTTP 500)']);
  });
});
