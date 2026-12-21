// The real ledger, API and worker in ONE process on ONE embedded Postgres (each service on its own database role, as in production).
// Only two things are faked: Telegram's HTTP API (globalThis.fetch for api.telegram.org) and the AI providers (worker ports).
// Service-to-service calls are real requests into the other service's Hono app; the HMAC is signed by the real client code
// and verified by the real ledger, so a wrong key or body would fail here exactly as in production.
import { LEGAL_VERSION } from '@archajon/shared';
import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { inject, it, vi } from 'vitest';
import { httpLedgerAdmin, httpBotAdmin } from '../../../services/api/src/admin/ports.ts';
import { createApp as createApi } from '../../../services/api/src/app.ts';
import { loadConfig } from '../../../services/api/src/config.ts';
import { connect } from '../../../services/api/src/db.ts';
import { HttpLedgerClient } from '../../../services/api/src/ledger-client.ts';
import { createApp as createLedger } from '../../../services/ledger/src/app.js';
import { httpTelegram } from '../../../services/ledger/src/telegram.js';
import { alertOwner } from '../../../services/worker/src/alerts.js';
import { outboxHandler, pumpOutboxes } from '../../../services/worker/src/outbox-consumer.js';
import type { Ports } from '../../../services/worker/src/ports.js';
import { httpLedgerCredit, httpLedgerRefund } from '../../../services/worker/src/rewards.js';
import { createRunner } from '../../../services/worker/src/runner.js';
import { HANDLERS, pgMaintenance } from '../../../services/worker/src/scheduler.js';
import type { WorkerConfig } from '../../../services/worker/src/config.js';

export const BOT_TOKEN = '123456789:FLOWS-bot-token-not-real-aaaaaaaaaaaa';
export const SESSION_KEY = 'flows-session-key-0123456789-abcdef-xyz';
export const HMAC_KEY = 'flows-internal-hmac-key-0123456789-abcdef';
export const LEDGER_URL = 'http://ledger.flows';
export const OWNER_CHAT = 9_000_001;
export const CORRECT = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];

const quiet = (url: string, max: number) => postgres(url, { max, onnotice: () => {} });

/** Telegram's Bot API as seen over HTTP: the ledger's real httpTelegram client and the worker's real alert client talk to this. */
export class FakeBotApi {
  calls: { method: string; body: Record<string, unknown> }[] = [];
  failRefund = false;
  private n = 0;
  handle(url: string, init?: RequestInit): Response {
    const method = new URL(url).pathname.split('/').pop()!;
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    this.calls.push({ method, body });
    const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }));
    if (method === 'createInvoiceLink') return ok(`https://t.me/$flows-${++this.n}`);
    if (method === 'refundStarPayment') return this.failRefund ? new Response(JSON.stringify({ ok: false }), { status: 400 }) : ok(true);
    if (method === 'sendMessage' || method === 'editUserStarSubscription') return ok(true);
    return new Response(JSON.stringify({ ok: false, description: `unfaked method ${method}` }), { status: 404 });
  }
  of(method: string) { return this.calls.filter((c) => c.method === method); }
}

/** The AI providers (never the network): the LLM/image port answers, or throws while `fail` is set. */
export class FakeProviders {
  fail: string | null = null;
  llm: unknown[] = [];
  ports: Ports = {
    llm: { generate: async (r) => { this.llm.push(r); if (this.fail) throw new Error(this.fail); return { text: `poem about ${r.prompt}` }; } },
    image: { generate: async () => { if (this.fail) throw new Error(this.fail); return { bytes: Buffer.from('PNG'), ext: 'png' as const }; } },
    video: { generate: async () => { if (this.fail) throw new Error(this.fail); return { bytes: Buffer.from('MP4') }; } },
    greeting: { render: async () => { throw new Error('not used in flows'); } },
    card: {
      still: async (r) => { if (this.fail) throw new Error(this.fail); writeFileSync(r.outPath, Buffer.from('CARDPNG')); },
      preview: async (r) => { if (this.fail) throw new Error(this.fail); writeFileSync(r.outPath, Buffer.from('CARDPREVIEW')); return { frames: 105, fps: 30 }; },
      fonts: async (r) => { if (this.fail) throw new Error(this.fail); writeFileSync(r.outPath, Buffer.from('CARDFONTS')); },
      designs: async (r) => { if (this.fail) throw new Error(this.fail); writeFileSync(r.outPath, Buffer.from('CARDDESIGNS')); },
      video: async (r) => { if (this.fail) throw new Error(this.fail); writeFileSync(r.outPath, Buffer.from('CARDMP4')); return { frames: 180, fps: 30 }; },
    },
  };
}

export async function boot() {
  const admin = quiet(inject('adminUrl'), 4);
  const coreSql = connect(inject('coreUrl'), 20);
  const ledgerSql = quiet(inject('ledgerUrl'), 20);
  const jobsSql = quiet(inject('jobsUrl'), 10);
  const bot = new FakeBotApi();
  const providers = new FakeProviders();
  // decision 94: the worker reports every AI kind as available (the flows test the paid path, not a missing key)
  await admin`insert into jobs.kind_availability(kind, available) values ('poem', true), ('ai_image', true), ('ai_video', true), ('greeting_video', true) on conflict (kind) do update set available = excluded.available`;

  // Telegram only: any other absolute URL would be a real network call, which a flow test must never make.
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://api.telegram.org/')) return bot.handle(u, init);
    throw new Error(`flows: unexpected network call to ${new URL(u).host}`);
  });

  const ledger = createLedger({ sql: ledgerSql, hmacKey: HMAC_KEY, telegram: httpTelegram(BOT_TOKEN) });
  /** service-to-service transport: straight into the ledger app, headers and body untouched (the ledger verifies the HMAC itself) */
  const toLedger = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    return ledger.request(u.pathname + u.search, init);
  }) as typeof fetch;
  const noBot = (async () => { throw new Error('bot service is not part of the flows'); }) as typeof fetch;

  const mediaDir = mkdtempSync(join(tmpdir(), 'archajon-flows-media-'));
  mkdirSync(join(mediaDir, 'out'), { recursive: true });
  const config = loadConfig({ BOT_TOKEN, SESSION_KEY, INTERNAL_HMAC_KEY: HMAC_KEY, DATABASE_URL_CORE: inject('coreUrl'), LEDGER_URL, ADMIN_ADJUST_DAILY_LIMIT: '2000', MEDIA_DIR: mediaDir });
  const api = createApi({
    sql: coreSql, config, now: Date.now,
    ledger: new HttpLedgerClient(LEDGER_URL, HMAC_KEY, Date.now, toLedger),
    admin: { ledger: httpLedgerAdmin(LEDGER_URL, HMAC_KEY, toLedger), bot: httpBotAdmin('http://bot.flows', HMAC_KEY, noBot) },
  });

  const port = pgMaintenance({ core: inject('coreUrl'), ledger: inject('ledgerUrl'), bot: inject('botUrl'), analytics: inject('analyticsUrl') }, jobsSql, (u) => postgres(u, { max: 6, onnotice: () => {} }));
  const wcfg = (id: string): WorkerConfig => ({ databaseUrl: '', maintenanceUrls: {}, mediaDir, port: 0, concurrency: 4, lockSeconds: 600, pollMs: 50, backoffBaseSeconds: 1, workerId: id, inputMaxAgeMs: 86_400_000 });
  const alert = { sql: jobsSql as never, ownerChatId: OWNER_CHAT };
  const refund = httpLedgerRefund(LEDGER_URL, HMAC_KEY, toLedger);
  const credit = httpLedgerCredit(LEDGER_URL, HMAC_KEY, toLedger);

  const worker = {
    /** one claim cycle of the real runner with the fake providers */
    runJobs: (id = 'flows-w') => createRunner({ sql: jobsSql, ports: providers.ports, config: wcfg(id) }).runOnce(),
    /** one pass over the core, jobs and ledger outboxes with the real consumer (guess notifications, job refunds, payment notifications) */
    pump: async () => {
      // a pass handles one batch per outbox: repeat until nothing is left (bounded)
      for (let i = 0; i < 30; i++) {
        const r = await pumpOutboxes({ port, log: () => {}, deps: { refund, alert }, sources: (schema) => ({ schema, tx: (fn) => port.tx(schema, fn) }) });
        if (r.handled === 0 && r.failed === 0) return;
      }
      throw new Error('outbox never drained');
    },
    /** the real scheduler handler that pays achievements and marathon prizes through the ledger */
    payRewards: () => (HANDLERS['ledger.pay_rewards'] as { run(c: never): Promise<unknown> }).run({ port, sql: jobsSql, mediaDir, log: () => {}, credit } as never),
    outboxHandler,
    alertOwner,
  };

  return {
    admin, coreSql, ledgerSql, jobsSql, bot, providers, ledger, api, worker, config, toLedger, mediaDir,
    async close() {
      vi.unstubAllGlobals();
      await port.close();
      await Promise.all([admin.end(), coreSql.end(), ledgerSql.end(), jobsSql.end()]);
      rmSync(mediaDir, { recursive: true, force: true });
    },
  };
}
export type Flows = Awaited<ReturnType<typeof boot>>;

// ---- Telegram-side helpers (what the Mini App and the bot would send) ----
export function signInitData(fields: Record<string, string>, botToken = BOT_TOKEN): string {
  const p = new URLSearchParams(fields);
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'));
  return p.toString();
}
export const initDataFor = (id: number, name = `User${id}`, startParam?: string) =>
  signInitData({ auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'AAH-flows', user: JSON.stringify({ id, first_name: name, language_code: 'uz' }), ...(startParam ? { start_param: startParam } : {}) });

/** A request to the API; a bearer token is optional. */
export async function call(f: Flows, method: string, path: string, o: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (o.token) headers['authorization'] = `Bearer ${o.token}`;
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  const res = await f.api.request(path, { method, headers, ...(o.body !== undefined ? { body: JSON.stringify(o.body) } : {}) });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

/** What the bot service would send to the ledger for a successful payment / pre-checkout (signed like every internal call). */
export async function internalLedger(f: Flows, method: 'GET' | 'POST', path: string, payload?: unknown) {
  const raw = payload === undefined ? '' : JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const res = await f.ledger.request(path, {
    method, headers: { 'content-type': 'application/json', 'x-internal-timestamp': ts, 'x-internal-signature': createHmac('sha256', HMAC_KEY).update(`${ts}.${raw}`).digest('hex') },
    ...(method === 'POST' ? { body: raw } : {}),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

export interface Person { id: number; token: string }
/** Signs in through /v1/auth exactly like the Mini App (initData -> session). */
/** Logs in the way the Mini App does. FLOWS-2: the API refuses everything but the gate routes until terms + privacy and an age exist, so by default the person also accepts them (adult); `bare: true` stays at the door. */
export async function signup(f: Flows, id: number, startParam?: string, o: { bare?: boolean } = {}): Promise<Person & { isNew: boolean }> {
  const r = await call(f, 'POST', '/v1/auth', { body: { initData: initDataFor(id, `User${id}`, startParam) } });
  if (r.status !== 200) throw new Error(`signup ${id}: ${r.status} ${r.text}`);
  const p = { id, token: r.json.token as string, isNew: r.json.user.isNew as boolean };
  if (!o.bare) await acceptLegalAndAge(f, p);
  return p;
}
export async function acceptLegalAndAge(f: Flows, p: Person, band = '18plus') {
  for (const kind of ['terms', 'privacy'] as const) {
    const r = await call(f, 'POST', '/v1/me/consents', { token: p.token, body: { kind, version: LEGAL_VERSION, granted: true } });
    if (r.status !== 201) throw new Error(`consent ${kind}: ${r.status} ${r.text}`);
  }
  return call(f, 'PUT', '/v1/me/age', { token: p.token, body: { band } });
}
export async function createTree(f: Flows, p: Person, correct = CORRECT): Promise<string> {
  const r = await call(f, 'POST', '/v1/trees', { token: p.token, body: { title: 'Mening archam', topic: 'friends', questions: correct.map((c, i) => ({ questionId: i + 1, correct: c })) } });
  if (r.status !== 201) throw new Error(`createTree: ${r.status} ${r.text}`);
  return r.json.id as string;
}
export async function seedQuestions(f: Flows, n = 30) {
  const have = Number((await f.admin`select count(*)::int as n from core.questions`)[0]!.n);
  for (let i = have + 1; i <= n; i++) await f.admin`insert into core.questions (topic, lang, body, options) values ('friends', 'uz', ${`Savol ${i}?`}, ${f.admin.json(['A', 'B', 'C', 'D'])})`;
}

// ---- ledger money helpers ----
/** Gives a user points the way the world does it: a verified Stars payment (not a back-door insert). */
export async function buyPack(f: Flows, userId: number, itemId = 'pack_10', charge = `chg-${userId}-${itemId}-${Math.random().toString(36).slice(2, 8)}`) {
  const inv = await internalLedger(f, 'POST', '/v1/invoices', { userId, itemId });
  if (inv.status !== 201) throw new Error(`invoice: ${inv.status} ${JSON.stringify(inv.json)}`);
  const payload = (await f.admin<{ payload: string }[]>`select payload from ledger.invoices where id = ${inv.json['invoiceId']}`)[0]!.payload;
  const paid = await internalLedger(f, 'POST', '/v1/stars/paid', { userId, telegramChargeId: charge, invoicePayload: payload, totalAmount: inv.json['stars'] });
  if (paid.status !== 200) throw new Error(`paid: ${paid.status} ${JSON.stringify(paid.json)}`);
  return { charge, payload, stars: inv.json['stars'] as number };
}
export const balanceOf = async (f: Flows, id: number) => Number((await f.admin`select balance from ledger.accounts where user_id = ${id}`)[0]?.balance ?? 0);

/** The ledger's books must always agree: balance = sum of entries per account, never negative, no duplicated idempotency keys. */
export async function expectLedgerInvariants(f: Flows, userIds: number[]) {
  const rows = await f.admin<{ user_id: string; balance: string; total: string; n: string }[]>`
    select a.user_id, a.balance, coalesce(sum(e.delta), 0) as total, count(e.id) as n
    from ledger.accounts a left join ledger.entries e on e.user_id = a.user_id
    where a.user_id = any(${userIds}) group by a.user_id, a.balance`;
  const problems: string[] = [];
  for (const r of rows) {
    if (Number(r.balance) !== Number(r.total)) problems.push(`user ${r.user_id}: balance ${r.balance} != sum(entries) ${r.total}`);
    if (Number(r.balance) < 0) problems.push(`user ${r.user_id}: negative balance ${r.balance}`);
  }
  const dup = await f.admin`select idempotency_key from ledger.entries where user_id = any(${userIds}) group by idempotency_key having count(*) > 1`;
  if (dup.length) problems.push(`duplicate idempotency keys: ${dup.map((d) => d['idempotency_key']).join(',')}`);
  // every entry's balance_after is the running sum of the deltas before it
  const drift = await f.admin`
    select user_id, id from (select user_id, id, balance_after, sum(delta) over (partition by user_id order by id) as run from ledger.entries where user_id = any(${userIds})) x
    where balance_after <> run`;
  if (drift.length) problems.push(`running balance drift at entries ${drift.map((d) => d['id']).join(',')}`);
  if (problems.length) throw new Error(`ledger invariants broken:\n${problems.join('\n')}`);
}

let seq = Date.now() % 1_000_000_000;
/** a Telegram user id nobody else in this run uses */
export const uid = () => ++seq;

/** Staff member: signs in like anybody, then the database grants the role (as the owner does by hand). */
export async function makeStaff(f: Flows, role: 'owner' | 'finance' | 'moderator' | 'support' | 'viewer'): Promise<Person> {
  const p = await signup(f, uid());
  await f.admin`insert into core.admin_users(user_id, role) values (${p.id}, ${role}) on conflict (user_id) do update set role = excluded.role`;
  return p;
}
/** Runs one admin action over the API, the way the web panel does. */
export const adminAct = (f: Flows, p: Person, body: Record<string, unknown>) => call(f, 'POST', '/v1/admin/actions', { token: p.token, body });

/** A test for a bug that is recorded in docs/flows/FINDINGS.md: skipped by default so `pnpm check` stays green, run with FLOWS_KNOWN=1 to watch it fail (and to see it pass once the bug is fixed). */
export const known: typeof it = (process.env['FLOWS_KNOWN'] === '1' ? it : it.skip) as typeof it;
