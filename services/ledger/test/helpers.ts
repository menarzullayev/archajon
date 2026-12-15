import { createHmac } from 'node:crypto';
import postgres from 'postgres';
import { inject } from 'vitest';
import { createApp } from '../src/app.js';
import type { TelegramPort } from '../src/telegram.js';

export const KEY = 'test-hmac-key-0123456789abcdef0123456789';
export const sql = postgres(inject('ledgerUrl'), { max: 20 });
/** Superuser connection: for tests that must tamper with rows the service role may not touch (expiry dates, amounts). */
export const admin = postgres(inject('adminUrl'), { max: 2, onnotice: () => {} });

export class FakeTelegram implements TelegramPort {
  calls: Array<[number, string]> = [];
  links: Array<{ title: string; description: string; payload: string; stars: number; subscriptionPeriodSeconds?: number | undefined }> = [];
  fail = false;
  failLink = false;
  async refundStarPayment(userId: number, chargeId: string) {
    this.calls.push([userId, chargeId]);
    if (this.fail) throw new Error('boom');
  }
  cancels: Array<[number, string, boolean]> = [];
  failCancel = false;
  async setSubscriptionCanceled(userId: number, chargeId: string, canceled: boolean) {
    this.cancels.push([userId, chargeId, canceled]);
    if (this.failCancel) throw new Error('telegram down');
  }
  failLinks = 0;   // the next N calls fail, then it recovers
  async createInvoiceLink(i: { title: string; description: string; payload: string; stars: number; subscriptionPeriodSeconds?: number }) {
    this.links.push(i);
    if (this.failLink || this.failLinks > 0) { this.failLinks = Math.max(0, this.failLinks - 1); throw new Error('telegram down'); }
    return `https://t.me/$invoice-${this.links.length}-${i.payload.slice(4, 12)}`;
  }
}
export const tg = new FakeTelegram();
export const app = createApp({ sql, hmacKey: KEY, telegram: tg });

export const sign = (ts: number, raw: string, key = KEY) => createHmac('sha256', key).update(`${ts}.${raw}`).digest('hex');
export const nowSec = () => Math.floor(Date.now() / 1000);

export async function call(method: 'GET' | 'POST', path: string, payload?: unknown, o: { ts?: number; key?: string; sig?: string } = {}) {
  const raw = payload === undefined ? '' : JSON.stringify(payload);
  const ts = o.ts ?? nowSec();
  const res = await app.request(path, {
    method,
    headers: { 'x-internal-timestamp': String(ts), 'x-internal-signature': o.sig ?? sign(ts, raw, o.key), 'content-type': 'application/json' },
    ...(method === 'POST' ? { body: raw } : {}),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}
export const post = (path: string, payload: unknown) => call('POST', path, payload);

// every test file gets its own id range: files share one database and module state is per file
let seq = 1_000_000 + Math.floor(Math.random() * 5_000_000) * 100;
export const uid = () => ++seq;
export const balanceOf = async (userId: number) => (await call('GET', `/v1/balance/${userId}`)).json.balance as number;
export const count = async (q: Promise<postgres.RowList<postgres.Row[]>>) => Number((await q)[0]?.n);
