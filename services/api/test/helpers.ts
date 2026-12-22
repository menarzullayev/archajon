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
import type { BotAdmin, FraudFlagRow, LedgerAdmin, PriceChange, PromoRow, RefundRequestRow, TicketRow, TicketThread } from '../src/admin/ports.ts';
import type { AvatarPort } from '../src/avatars.ts';

export const BOT_TOKEN = '123456789:TEST-bot-token-not-real-aaaaaaaaaaaa';
export const SESSION_KEY = 'session-key-for-tests-0123456789-abcdef';
export const CORRECT = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];

/** Telegram profile photos faked: records the Telegram user ids asked for and answers from `photo` (null = no photo). */
export class FakeAvatars implements AvatarPort {
  calls: number[] = [];
  photo: Uint8Array | null = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  fail = false;
  async fetchPhoto(telegramUserId: number) {
    this.calls.push(telegramUserId);
    if (this.fail) throw new Error('telegram down: secret-ish token 123456');
    return this.photo;
  }
}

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
  gifts: { fromUserId?: number; userId?: number; code?: string; amount?: number; idempotencyKey?: string }[] = [];
  giftAnswer: { amount: number; status: 'open' | 'claimed' | 'expired'; expiresAt: string; fromUserId: number; toUserId: number | null } = { amount: 5, status: 'open', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: null };
  async createGift(req: { fromUserId: number; amount: number; idempotencyKey: string }) {
    this.gifts.push(req);
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { code: 'AbCdEf123456', expiresAt: '2027-01-08T00:00:00.000Z', balance: 7, duplicate: false };
  }
  async claimGift(code: string, userId: number) {
    this.gifts.push({ code, userId });
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { amount: 5, balance: 12, duplicate: false };
  }
  async giftInfo(code: string) {
    this.gifts.push({ code });
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return this.giftAnswer;
  }
  credits: import('@archajon/shared').ApplyEntryRequest[] = [];
  creditFail = false;
  /** the ledger answers this refusal (e.g. EARN_LIMIT) to the next credit */
  creditRefuse: { status: number; code: string } | null = null;
  async credit(req: import('@archajon/shared').ApplyEntryRequest) {
    this.credits.push(req);
    if (this.creditRefuse) { const r = this.creditRefuse; this.creditRefuse = null; throw new LedgerError(r.status, r.code); }
    if (this.creditFail || this.fail) throw new Error('ledger down: secret-ish detail 12345');
    const seen = this.credits.filter((c) => c.idempotencyKey === req.idempotencyKey).length > 1;
    return { entryId: this.credits.length, balance: 10 + this.credits.length, duplicate: seen };
  }
  referral = { credited: 3, points: 3 };
  async referralSummary(userId: number) { if (this.fail) throw new Error('ledger down: secret-ish detail 12345'); return { userId, ...this.referral }; }
  refundAsks: ({ userId: number; reason?: string | undefined } & ({ chargeId: string } | { paymentId: number }))[] = [];
  async requestRefund(userId: number, ref: { chargeId: string } | { paymentId: number }, reason?: string) {
    this.refundAsks.push({ userId, ...ref, reason });
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { id: 5, status: 'requested' as const };
  }
  spends: import('@archajon/shared').SpendRequest[] = [];
  refunds: import('@archajon/shared').SpendRefundRequest[] = [];
  spendError: { status: number; code: string } | null = null;
  proUntil: string | null = null;
  balance = 20;
  async spend(req: import('@archajon/shared').SpendRequest) {
    this.spends.push(req);
    if (this.spendError) throw new LedgerError(this.spendError.status, this.spendError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    this.balance -= 3;
    return { charged: 3, balance: this.balance, duplicate: false, ...(this.proUntil ? { proUntil: this.proUntil } : {}) };
  }
  async refundSpend(req: import('@archajon/shared').SpendRefundRequest) { this.refunds.push(req); return { credited: 3, balance: this.balance += 3, duplicate: false }; }
  async createInvoice(req: import('@archajon/shared').InvoiceRequest) {
    this.invoices.push(req);
    if (this.invoiceError) throw new LedgerError(this.invoiceError.status, this.invoiceError.code);
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    return { invoiceId: '11111111-2222-4333-8444-555555555555', link: `https://t.me/$fake-${req.itemId}`, stars: 35, expiresAt: '2030-01-01T00:00:00.000Z' };
  }
  entriesAsked: { userId: number; limit: number; cursor?: number | undefined }[] = [];
  entriesRows: import('@archajon/shared').EntriesResponse['entries'] = [];
  async entries(userId: number, limit: number, cursor?: number) {
    this.entriesAsked.push({ userId, limit, cursor });
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    const rows = this.entriesRows.filter((r) => cursor === undefined || r.id < cursor).slice(0, limit + 1);
    const page = rows.slice(0, limit);
    return { userId, entries: page, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
  }
  paymentsAsked: { userId: number; limit: number; cursor?: number | undefined }[] = [];
  paymentsRows: import('@archajon/shared').PaymentsResponse['payments'] = [];
  async payments(userId: number, limit: number, cursor?: number) {
    this.paymentsAsked.push({ userId, limit, cursor });
    if (this.fail) throw new Error('ledger down: secret-ish detail 12345');
    const rows = this.paymentsRows.filter((r) => cursor === undefined || r.id < cursor).slice(0, limit + 1);
    const page = rows.slice(0, limit);
    return { userId, payments: page, nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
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

/** This worker's copy of the test database (globalSetup.ts makes archajon_w1..N; VITEST_POOL_ID is 1-based). */
export function workerUrl(key: 'adminUrl' | 'coreUrl' | 'ledgerUrl'): string {
  return inject(key).replace(/\/archajon$/, `/archajon_w${Number(process.env.VITEST_POOL_ID ?? 1)}`);
}

export async function makeEnv(overrides: Record<string, string> = {}, extra: { documents?: import('../src/documents.ts').DocumentPort; secrets?: { ring: import('@archajon/shared').KeyRing; pepper: string }; limits?: { perUser: number; writesPerUser: number; authPerIp: number }; admin?: { ledger: LedgerAdmin; bot: BotAdmin }; oidc?: import('../src/oidc.ts').OidcPort; botLanguage?: import('../src/admin/ports.ts').BotLanguage; botVideo?: import('../src/admin/ports.ts').BotVideo; avatars?: AvatarPort } = {}): Promise<Env> {
  const config = loadConfig({
    BOT_TOKEN, SESSION_KEY, INTERNAL_HMAC_KEY: 'internal-hmac-key-test', DATABASE_URL_CORE: workerUrl('coreUrl'), ...overrides,
  });
  const core = connect(config.DATABASE_URL_CORE, 20);
  const admin = connect(workerUrl('adminUrl'), 2);
  const ledger = new FakeLedger();
  const clock = { ms: Date.now() };
  const app = createApp({ sql: core, config, ledger, now: () => clock.ms, ...(extra.secrets ? { secrets: pgSecrets(core, extra.secrets.ring, extra.secrets.pepper) } : {}), ...(extra.admin ? { admin: extra.admin } : {}), ...(extra.documents ? { documents: extra.documents } : {}),...(extra.oidc ? { oidc: extra.oidc } : {}), ...(extra.botLanguage ? { botLanguage: extra.botLanguage } : {}), ...(extra.botVideo ? { botVideo: extra.botVideo } : {}), ...(extra.avatars ? { avatars: extra.avatars } : {}), limits: extra.limits ?? { perUser: 1_000_000, writesPerUser: 1_000_000, authPerIp: 1_000_000 } });
  return { app, admin, core, ledger, clock, config, close: async () => { await core.end(); await admin.end(); } };
}

export async function reset(env: Env): Promise<void> {
  await env.admin`truncate core.users, core.questions, core.outbox, core.groups, core.marathons, core.content_restrictions restart identity cascade`;
  await env.admin`truncate core.admin_view_log, core.admin_pending, core.admin_broadcasts, bot.broadcasts, bot.broadcast_deliveries, core.audit_log, core.notifications, core.rate_limit_counters, core.user_sources, core.source_purchases, core.app_news, ops.incidents, ops.incident_events`;
  // idea 37/13 and the guest tokens: their tables are per test database too (the guest one was never cleared: a file that ran after another saw its rows)
  await env.admin`truncate core.guest_tokens_used`;
  // decision 94: the worker reports every AI kind as available (tests of a missing key set one to false themselves)
  await env.admin`insert into jobs.kind_availability(kind, available) values ('poem', true), ('ai_image', true), ('ai_video', true), ('greeting_video', true) on conflict (kind) do update set available = excluded.available`;
  env.ledger.calls = [];
  env.ledger.fail = false;
  env.ledger.entriesAsked = [];
  env.ledger.entriesRows = [];
  env.ledger.paymentsAsked = [];
  env.ledger.paymentsRows = [];
  env.ledger.invoices = [];
  env.ledger.spends = [];
  env.ledger.cancels = [];
  env.ledger.entitlementsAnswer = null;
  env.ledger.refunds = [];
  env.ledger.spendError = null;
  env.ledger.balance = 20;
  env.ledger.invoiceError = null;
  env.ledger.credits = [];
  env.ledger.creditRefuse = null;
  env.ledger.creditFail = false;
  env.ledger.referral = { credited: 3, points: 3 };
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
  if (r.status === 200) await grantGate(env, user.id).catch(() => {});
  return { ...r, token: r.json?.token as string };
}

/** Inserts a user who has NOT accepted the terms or declared an age (FLOWS-2: the API gate refuses them everywhere but the gate routes) and returns a session token. */
export async function mkFreshUser(env: Env, id: number, name = `User${id}`, region?: string): Promise<string> {
  await env.admin`insert into core.users (id, first_name, region) values (${id}, ${name}, ${region ?? null}) on conflict do nothing`;
  return signSession(id, env.clock.ms, 900, SESSION_KEY);
}

/** Records terms + privacy at the version the env requires and an adult age band, straight in the database. */
export async function grantGate(env: Env, id: number): Promise<void> {
  await env.admin`insert into core.user_consents (user_id, kind, version, granted) values (${id}, 'terms', ${env.config.CONSENT_TERMS_VERSION}, true), (${id}, 'privacy', ${env.config.CONSENT_PRIVACY_VERSION}, true)`;
  await env.admin`update core.users set age_band = '18plus', age_confirmed_at = now() where id = ${id} and age_band is null`;
}

/** Inserts a user who passed the consent and age gate and returns a valid session token (for tests that are not about the gate). */
export async function mkUser(env: Env, id: number, name = `User${id}`, region?: string): Promise<string> {
  const token = await mkFreshUser(env, id, name, region);
  const [has] = await env.admin`select 1 from core.user_consents where user_id = ${id} limit 1`;
  if (!has) await grantGate(env, id);
  return token;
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

/** The ledger's admin side, faked: records every call and answers from fields the test sets. A LedgerError set in `fail` is thrown by the next call. */
export class FakeLedgerAdmin implements LedgerAdmin {
  calls: { method: string; args: unknown[] }[] = [];
  fail: Error | null = null;
  refunds: RefundRequestRow[] = [];
  flags: FraudFlagRow[] = [];
  promoRows: PromoRow[] = [];
  priceChanges: PriceChange[] = [];
  up = true;
  private rec<T>(method: string, args: unknown[], value: T): T {
    this.calls.push({ method, args });
    if (this.fail) { const e = this.fail; this.fail = null; throw e; }
    return value;
  }
  async refundRequests(status: string) { return this.rec('refundRequests', [status], this.refunds); }
  async decideRefund(id: number, by: number, decision: 'approve' | 'reject') { return this.rec('decideRefund', [id, by, decision], { id, status: decision === 'approve' ? 'refunded' : 'rejected' }); }
  async fraudFlags(status: string) { return this.rec('fraudFlags', [status], this.flags); }
  async reviewFlag(id: number, by: number, status: 'confirmed' | 'dismissed') { return this.rec('reviewFlag', [id, by, status], { status }); }
  async revenue(from: string, to: string) { return this.rec('revenue', [from, to], { revenue: [{ day: from, kind: 'points_pack', payments: 2, stars: 54 }], refunds: [] }); }
  async subscriptions() { return this.rec('subscriptions', [], [{ month: '2026-12-01', kind: 'started', events: 3 }]); }
  adjustments: { userId: number; delta: number; ref: string; key: string }[] = [];
  async adjustPoints(r: { userId: number; delta: number; ref: string; key: string }) { this.rec('adjustPoints', [r], null); this.adjustments.push(r); return { balance: 10 + r.delta, duplicate: false }; }
  async promos() { return this.rec('promos', [], this.promoRows); }
  async createPromo(r: { code: string; rewardPoints: number; maxUses: number | null; validTo: string | null; by: number }) { return this.rec('createPromo', [r], { code: r.code }); }
  async deactivatePromo(code: string, by: number) { return this.rec('deactivatePromo', [code, by], { code, active: false as const }); }
  async syncPrices(version: string, by: number) { return this.rec('syncPrices', [version, by], { version, changes: this.priceChanges }); }
  async health() { return this.up; }
}

/** The bot's support side, faked. */
export class FakeBotAdmin implements BotAdmin {
  calls: { method: string; args: unknown[] }[] = [];
  fail: Error | null = null;
  up = true;
  list: TicketRow[] = [{ id: 1, userId: 77, topic: 'payment', status: 'open', chargeId: null, messages: 1, updatedAt: '2026-12-14T10:00:00.000Z' }];
  thread: TicketThread | null = { ...this.list[0]!, thread: [{ author: 'user', at: '2026-12-14T10:00:00.000Z', body: 'my secret payment problem text' }] };
  private rec<T>(method: string, args: unknown[], value: T): T {
    this.calls.push({ method, args });
    if (this.fail) { const e = this.fail; this.fail = null; throw e; }
    return value;
  }
  async health() { return this.up; }
  async tickets(status: string) { return this.rec('tickets', [status], this.list); }
  async ticket(id: number) { return this.rec('ticket', [id], this.thread); }
  async reply(id: number, text: string, actor: number) { return this.rec('reply', [id, text, actor], { sent: true }); }
  async close(id: number) { return this.rec('close', [id], { closed: true }); }
  async linkCharge(id: number, chargeId: string) { return this.rec('linkCharge', [id, chargeId], { linked: true }); }
}

export type AdminRoleName = 'owner' | 'moderator' | 'support' | 'viewer' | 'finance';
/** An env with the admin ports faked, one staff member per role (ids 101..105) and their session tokens. */
export async function makeAdminEnv(overrides: Record<string, string> = {}) {
  const fakes = { ledger: new FakeLedgerAdmin(), bot: new FakeBotAdmin() };
  const env = await makeEnv(overrides, { admin: fakes });
  return { env, fakes };
}
export const STAFF_IDS: Record<AdminRoleName, number> = { owner: 101, moderator: 102, support: 103, viewer: 104, finance: 105 };
export async function seedStaff(env: Env): Promise<Record<AdminRoleName, string>> {
  const out = {} as Record<AdminRoleName, string>;
  for (const [role, id] of Object.entries(STAFF_IDS) as [AdminRoleName, number][]) {
    out[role] = await mkUser(env, id, `Staff${role}`);
    await env.admin`insert into core.admin_users(user_id, role) values (${id}, ${role}) on conflict (user_id) do update set role = excluded.role`;
  }
  return out;
}
