import { createHmac } from 'node:crypto';
import { inject } from 'vitest';
import type { Hono } from 'hono';
import { createApp } from '../src/app.ts';
import { signSession } from '../src/auth.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { connect, type Sql } from '../src/db.ts';
import type { AppEnv } from '../src/http.ts';
import { LedgerError, type LedgerClient } from '../src/ledger-client.ts';
import { pgSecrets } from '../src/secrets.ts';

export const BOT_TOKEN = '123456789:TEST-bot-token-not-real-aaaaaaaaaaaa';
export const SESSION_KEY = 'session-key-for-tests-0123456789-abcdef';
export const CORRECT = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];

export class FakeLedger implements LedgerClient {
  calls: { referrerId: number; newUserId: number }[] = [];
  invoices: import('@archajon/shared').InvoiceRequest[] = [];
  invoiceError: { status: number; code: string } | null = null;
  fail = false;
  entitlementsAnswer: import('@archajon/shared').EntitlementsResponse | null = null;
  cancels: number[] = [];
  async entitlements(userId: number) { if (this.fail) throw new Error('ledger down: secret-ish detail 12345'); return this.entitlementsAnswer ?? { userId, pro: { active: false }, items: [] }; }
  async cancelSubscription(userId: number) {
    this.cancels.push(userId);
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    return { cancelled: true as const, validUntil: '2030-01-01T00:00:00.000Z' };
  }
  async balanceOf(userId: number) { if (this.fail) throw new Error('ledger down: secret-ish detail 12345'); return userId === 47 ? 12 : 0; }
  promos: { userId: number; code: string; country?: string | undefined }[] = [];
  transfers: { fromUserId: number; toUserId: number; amount: number; idempotencyKey: string }[] = [];
  async redeemPromo(userId: number, code: string, country?: string) {
    this.promos.push({ userId, code, country });
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { balance: 10, duplicate: false };
  }
  async transfer(req: { fromUserId: number; toUserId: number; amount: number; idempotencyKey: string }) {
    this.transfers.push(req);
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { balance: 7, duplicate: false };
  }
  refundAsks: { userId: number; chargeId: string; reason?: string | undefined }[] = [];
  async requestRefund(userId: number, chargeId: string, reason?: string) {
    this.refundAsks.push({ userId, chargeId, reason });
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { id: 5, status: 'requested' as const };
  }
  spends: import('@archajon/shared').SpendRequest[] = [];
  refunds: import('@archajon/shared').SpendRefundRequest[] = [];
  spendError: { status: number; code: string } | null = null;
  balance = 20;
  async spend(req: import('@archajon/shared').SpendRequest) {
    this.spends.push(req);
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    this.balance -= 3;
    return { charged: 3, balance: this.balance, duplicate: false };
  }
  async refundSpend(req: import('@archajon/shared').SpendRefundRequest) { this.refunds.push(req); return { credited: 3, balance: this.balance += 3, duplicate: false }; }
  async createInvoice(req: import('@archajon/shared').InvoiceRequest) {
    this.invoices.push(req);
    if (this.invoiceError) throw new LedgerError(this.invoiceError.status, this.invoiceError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { invoiceId: '11111111-2222-4333-8444-555555555555', link: `https://t.me/$fake-${req.itemId}`, stars: 35, expiresAt: '2030-01-01T00:00:00.000Z' };
  }
  async creditReferral(a: { referrerId: number; newUserId: number }): Promise<void> {
    this.calls.push(a);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
  }
}

export interface Env {
  app: Hono<AppEnv>;
  admin: Sql;
  core: Sql;
  ledger: FakeLedger;
  clock: { ms: number };
  config: Config;
  close(): Promise<void>;
}

export async function makeEnv(overrides: Record<string, string> = {}, extra: { secrets?: { ring: import('@archajon/shared').KeyRing; pepper: string }; limits?: { perUser: number; writesPerUser: number; authPerIp: number } } = {}): Promise<Env> {
  const config = loadConfig({
    BOT_TOKEN, SESSION_KEY, INTERNAL_HMAC_KEY: 'internal-hmac-key-test', DATABASE_URL_CORE: inject('coreUrl'), ...overrides,
  });
  const core = connect(config.DATABASE_URL_CORE, 20);
  const admin = connect(inject('adminUrl'), 2);
  const ledger = new FakeLedger();
  const clock = { ms: Date.now() };
  const app = createApp({ sql: core, config, ledger, now: () => clock.ms, ...(extra.secrets ? { secrets: pgSecrets(core, extra.secrets.ring, extra.secrets.pepper) } : {}), limits: extra.limits ?? { perUser: 1_000_000, writesPerUser: 1_000_000, authPerIp: 1_000_000 } });
  return { app, admin, core, ledger, clock, config, close: async () => { await core.end(); await admin.end(); } };
}

export async function reset(env: Env): Promise<void> {
  await env.admin`truncate core.users, core.questions, core.outbox, core.groups restart identity cascade`;
  env.ledger.calls = [];
  env.ledger.fail = false;
  env.ledger.invoices = [];
  env.ledger.spends = [];
  env.ledger.cancels = [];
  env.ledger.entitlementsAnswer = null;
  env.ledger.refunds = [];
  env.ledger.spendError = null;
  env.ledger.balance = 20;
  env.ledger.invoiceError = null;
  env.clock.ms = Date.now();
}

export interface TgUser { id: number; first_name: string; username?: string; language_code?: string; is_premium?: boolean }

/** Signs initData exactly like Telegram does (HMAC key = HMAC("WebAppData", token)). */
export function signInitData(fields: Record<string, string>, botToken = BOT_TOKEN): string {
  const p = new URLSearchParams(fields);
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}

export function initDataFor(env: Env, user: TgUser, o: { authDate?: number; botToken?: string; startParam?: string } = {}): string {
  const f: Record<string, string> = {
    auth_date: String(o.authDate ?? Math.floor(env.clock.ms / 1000)),
    query_id: 'AAH-test',
    user: JSON.stringify(user),
  };
  if (o.startParam) f['start_param'] = o.startParam;
  return signInitData(f, o.botToken);
}

export async function call(env: Env, method: string, path: string, o: { token?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  if (o.token) headers['authorization'] = `Bearer ${o.token}`;
  let body: string | undefined;
  if (o.raw !== undefined) body = o.raw;
  else if (o.body !== undefined) body = JSON.stringify(o.body);
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await env.app.request(path, { method, headers, ...(body !== undefined ? { body } : {}) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* non-JSON body */ }
  return { status: res.status, json, text };
}

export async function login(env: Env, user: TgUser, startParam?: string) {
  const r = await call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, user), ...(startParam ? { startParam } : {}) } });
  return { ...r, token: r.json?.token as string };
}

/** Inserts a user directly and returns a valid session token (for tests that are not about login). */
export async function mkUser(env: Env, id: number, name = `User${id}`, region?: string): Promise<string> {
  await env.admin`insert into core.users (id, first_name, region) values (${id}, ${name}, ${region ?? null}) on conflict do nothing`;
  return signSession(id, env.clock.ms, 900, SESSION_KEY);
}

export async function seedQuestions(env: Env, n = 30, topic = 'friends', lang = 'uz'): Promise<void> {
  for (let i = 1; i <= n; i++) {
    await env.admin`insert into core.questions (topic, lang, body, options) values (${topic}, ${lang}, ${`Savol raqami ${i}?`}, ${env.admin.json(['A', 'B', 'C', 'D'])})`;
  }
}

/** Creates the owner's tree through the API with built-in questions 1..10 and the given correct answers. */
export async function mkTree(env: Env, token: string, correct = CORRECT, title = 'Mening archam'): Promise<string> {
  const r = await call(env, 'POST', '/v1/trees', {
    token, body: { title, topic: 'friends', questions: correct.map((c, i) => ({ questionId: i + 1, correct: c })) },
  });
  if (r.status !== 201) throw new Error(`mkTree failed: ${r.status} ${r.text}`);
  return r.json.id as string;
}

export const guessBody = (answers: number[], displayName = 'Do\'st') => ({ answers, displayName });
