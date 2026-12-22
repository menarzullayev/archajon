import { z } from 'zod';
import { LedgerError, signInternal } from '../ledger-client.ts';

export interface RefundRequestRow { id: number; telegramChargeId: string; userId: number; reason: string | null; status: string; decidedBy: number | null; createdAt: string }
export interface FraudFlagRow { id: number; userId: number; kind: string; score: number; details: unknown; status: string; createdAt: string }
export interface PromoRow { code: string; rewardPoints: number; maxUses: number | null; used: number; validTo: string | null; active: boolean }
export interface PriceChange { itemId: string; kind: string; from: { points: number | null; stars: number | null } | null; to: { points: number | null; stars: number | null } }

/** The ledger's admin side (refund requests, fraud flags, reports, manual points, promo codes, price catalogue). The ledger decides and audits; the API only forwards a decision a role was allowed to make. */
export interface LedgerAdmin {
  refundRequests(status: string): Promise<RefundRequestRow[]>;
  decideRefund(id: number, decidedBy: number, decision: 'approve' | 'reject'): Promise<{ id: number; status: string }>;
  fraudFlags(status: string): Promise<FraudFlagRow[]>;
  reviewFlag(id: number, reviewedBy: number, status: 'confirmed' | 'dismissed'): Promise<{ status: string }>;
  revenue(from: string, to: string): Promise<{ revenue: unknown[]; refunds: unknown[] }>;
  subscriptions(): Promise<{ month: string; kind: string; events: number }[]>;
  adjustPoints(r: { userId: number; delta: number; ref: string; key: string }): Promise<{ balance: number; duplicate: boolean }>;
  promos(): Promise<PromoRow[]>;
  createPromo(r: { code: string; rewardPoints: number; maxUses: number | null; validTo: string | null; by: number }): Promise<{ code: string }>;
  deactivatePromo(code: string, by: number): Promise<{ code: string; active: false }>;
  /** Makes the ledger's price catalogue equal the deployed packages/shared snapshot of exactly this PRICES_VERSION; refuses (PRICES_VERSION_MISMATCH) when versions differ. */
  syncPrices(version: string, by: number): Promise<{ version: string; changes: PriceChange[] }>;
  health(): Promise<boolean>;
}

export interface TicketRow { id: number; userId: number; topic: string; status: string; chargeId: string | null; messages: number; updatedAt: string }
export interface TicketThread extends TicketRow { thread: { author: 'user' | 'staff'; at: string; body: string }[] }
/** The bot owns the support tables and the encryption keys: decrypted text exists only in the bot and only when the API asks for it after writing the view log. */
export interface BotAdmin {
  health(): Promise<boolean>;
  tickets(status: string): Promise<TicketRow[]>;
  ticket(id: number): Promise<TicketThread | null>;
  reply(id: number, text: string, actor: number): Promise<{ sent: boolean }>;
  close(id: number): Promise<{ closed: boolean }>;
  linkCharge(id: number, chargeId: string): Promise<{ linked: boolean }>;
}

/** The other service did not answer, answered 5xx, or answered something this API cannot read: the caller sees 502, never the details. */
export class UpstreamError extends Error {
  constructor(detail: string) { super(`upstream: ${detail}`); this.name = 'UpstreamError'; }
}

type Fetch = typeof fetch;
/** HMAC `${timestamp}.${rawBody}` like every internal call. */
async function signed(f: Fetch, base: string, key: string, method: 'GET' | 'POST', path: string, body: unknown, timeoutMs: number): Promise<{ status: number; json: any }> {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const res = await f(`${base}${path}`, {
    method, headers: { 'content-type': 'application/json', 'x-internal-timestamp': ts, 'x-internal-signature': signInternal(key, ts, raw) },
    ...(method === 'POST' ? { body: raw } : {}), signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => { throw new UpstreamError('unreachable'); });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

function ok<T>(r: { status: number; json: any }, schema: z.ZodType<T>): T {
  if (r.status >= 400 && r.status < 500 && typeof r.json?.error === 'string') throw new LedgerError(r.status, r.json.error);
  if (r.status >= 400) throw new UpstreamError(`HTTP ${r.status}`);
  try { return schema.parse(r.json); } catch { throw new UpstreamError('unexpected answer'); }
}

const iso = z.union([z.string(), z.date()]).transform((d) => (d instanceof Date ? d.toISOString() : d));

export function httpLedgerAdmin(base: string, key: string, f: Fetch = fetch): LedgerAdmin {
  const get = (p: string) => signed(f, base, key, 'GET', p, undefined, 8000);
  const post = (p: string, b: unknown) => signed(f, base, key, 'POST', p, b, 15000);
  const Refund = z.object({ requests: z.array(z.object({ id: z.number().int(), telegramChargeId: z.string(), userId: z.number().int(), reason: z.string().nullable(), status: z.string(), decidedBy: z.number().int().nullable(), createdAt: iso })) });
  const Flags = z.object({ flags: z.array(z.object({ id: z.number().int(), userId: z.number().int(), kind: z.string(), score: z.number().int(), details: z.unknown(), status: z.string(), createdAt: iso })) });
  const Promo = z.object({ promos: z.array(z.object({ code: z.string(), rewardPoints: z.number().int(), maxUses: z.number().int().nullable(), used: z.number().int(), validTo: iso.nullable(), active: z.boolean() })) });
  return {
    async refundRequests(status) { return ok(await get(`/v1/refund-requests?status=${encodeURIComponent(status)}`), Refund).requests; },
    async decideRefund(id, decidedBy, decision) { return ok(await post(`/v1/refund-requests/${id}/decision`, { decidedBy, decision }), z.object({ id: z.number().int(), status: z.string() }).passthrough()); },
    async fraudFlags(status) { return ok(await get(`/v1/fraud-flags?status=${encodeURIComponent(status)}`), Flags).flags; },
    async reviewFlag(id, reviewedBy, status) { return ok(await post(`/v1/fraud-flags/${id}/review`, { reviewedBy, status }), z.object({ status: z.string() }).passthrough()); },
    async revenue(from, to) { return ok(await get(`/v1/reports/revenue?from=${from}&to=${to}`), z.object({ revenue: z.array(z.unknown()), refunds: z.array(z.unknown()) })); },
    async subscriptions() { return ok(await get('/v1/reports/subscriptions'), z.object({ subscriptions: z.array(z.object({ month: z.string(), kind: z.string(), events: z.number().int() })) })).subscriptions; },
    async adjustPoints(r) { return ok(await post('/v1/entries', { userId: r.userId, delta: r.delta, reason: 'admin_adjust', ref: r.ref, idempotencyKey: r.key }), z.object({ balance: z.number().int(), duplicate: z.boolean() }).passthrough()); },
    async promos() { return ok(await get('/v1/promo-codes'), Promo).promos; },
    async createPromo(r) { return ok(await post('/v1/promo-codes', { code: r.code, rewardPoints: r.rewardPoints, maxUses: r.maxUses, validTo: r.validTo, createdBy: r.by }), z.object({ code: z.string() })); },
    async deactivatePromo(code, by) { return ok(await post(`/v1/promo-codes/${encodeURIComponent(code)}/deactivate`, { by }), z.object({ code: z.string(), active: z.literal(false) })); },
    async syncPrices(version, by) {
      const Side = z.object({ points: z.number().int().nullable(), stars: z.number().int().nullable() });
      return ok(await post('/v1/prices/sync', { pricesVersion: version, by }), z.object({ version: z.string(), changes: z.array(z.object({ itemId: z.string(), kind: z.string(), from: Side.nullable(), to: Side })) }));
    },
    async health() { try { return (await get('/health')).status === 200; } catch { return false; } },
  };
}

export function httpBotAdmin(base: string, key: string, f: Fetch = fetch): BotAdmin {
  const get = (p: string) => signed(f, base, key, 'GET', p, undefined, 5000);
  const post = (p: string, b: unknown) => signed(f, base, key, 'POST', p, b, 10000);
  const Ticket = z.object({ id: z.number().int(), userId: z.number().int(), topic: z.string(), status: z.string(), chargeId: z.string().nullable(), messages: z.number().int(), updatedAt: iso });
  return {
    async health() { try { return (await get('/health')).status === 200; } catch { return false; } },
    async tickets(status) { return ok(await get(`/internal/admin/support/tickets?status=${encodeURIComponent(status)}`), z.object({ tickets: z.array(Ticket) })).tickets; },
    async ticket(id) {
      const r = await get(`/internal/admin/support/tickets/${id}`);
      if (r.status === 404) return null;
      return ok(r, Ticket.extend({ thread: z.array(z.object({ author: z.enum(['user', 'staff']), at: iso, body: z.string() })) })) as TicketThread;
    },
    async reply(id, text, actor) { return ok(await post(`/internal/admin/support/tickets/${id}/reply`, { text, actor }), z.object({ sent: z.boolean() })); },
    async close(id) { return ok(await post(`/internal/admin/support/tickets/${id}/close`, {}), z.object({ closed: z.boolean() })); },
    async linkCharge(id, chargeId) { return ok(await post(`/internal/admin/support/tickets/${id}/charge`, { chargeId }), z.object({ linked: z.boolean() })); },
  };
}

/**
 * The language the BOT keeps for a person (bot.user_state): the API asks it once when a person has not chosen a language yet (a choice made in the bot before the Mini App was ever opened),
 * and tells it when the person chooses in the Mini App. Both calls are best effort: a bot that does not answer changes nothing.
 */
export interface BotLanguage {
  get(userId: number): Promise<string | null>;
  set(userId: number, lang: string): Promise<void>;
}
/** idea 23: the file_id of the person's latest card video, kept by the bot (the API never reads the bot's tables). */
export interface BotVideo { get(userId: number): Promise<string | null>; }
export function httpBotVideo(base: string, key: string, f: Fetch = fetch): BotVideo {
  return {
    async get(userId) { return ok(await signed(f, base, key, 'GET', `/internal/users/${userId}/video`, undefined, 700), z.object({ fileId: z.string().nullable() })).fileId; },
  };
}
export function httpBotLanguage(base: string, key: string, f: Fetch = fetch): BotLanguage {
  return {
    async get(userId) { return ok(await signed(f, base, key, 'GET', `/internal/users/${userId}/language`, undefined, 700), z.object({ lang: z.string().nullable() })).lang; },
    async set(userId, lang) { ok(await signed(f, base, key, 'POST', `/internal/users/${userId}/language`, { lang }, 2000), z.object({ updated: z.boolean() })); },
  };
}

