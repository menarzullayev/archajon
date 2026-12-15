import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import type { Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';
import { UpstreamError } from './ports.ts';
import { alertOwners } from './alerts.ts';
import { ACTIONS } from './registry.ts';
import type { AdminAction, AdminCtx, AdminRequest, AdminResponse, AdminRole, Sql, Via } from './types.ts';

export const ADMIN_CALLS_PER_MINUTE = 120;
/** A high-risk action waits this long for its second step (the database default of core.admin_pending.expires_at is the same 5 minutes). */
export const PENDING_MINUTES = 5;
const Reason = z.string().trim().min(3).max(300);
const Token = z.string().uuid();

export async function roleOf(sql: Sql, userId: number): Promise<AdminRole | null> {
  const [r] = await sql<{ role: AdminRole }[]>`select role from core.admin_users where user_id = ${userId}`;
  return r?.role ?? null;
}

const audit = (sql: Sql, actor: number, action: string, target: [string, string] | null, details: Record<string, unknown>, trace: string | null) =>
  sql`insert into core.audit_log(actor_id, action, target_kind, target_id, details, trace_id)
      values (${actor}, ${action}, ${target?.[0] ?? null}, ${target?.[1] ?? null}, ${sql.json(details as never)}, ${trace})`;

/** A ledger refusal (4xx) becomes the same code and status for the caller; anything else from the ledger is a 502. */
function mapLedger(e: unknown): never {
  if (e instanceof LedgerError) {
    const s = ([400, 403, 404, 409, 422, 429] as const).find((x) => x === e.status);
    throw new ApiError(s ?? 502, s ? e.code : 'PAYMENT_UNAVAILABLE');
  }
  if (e instanceof UpstreamError) throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
  throw e;
}

/**
 * The one door for every admin action, whichever channel brought it (web panel session or the owner's bot).
 * Order: who is asking (role from core.admin_users, never from the caller) -> may this role do this action -> input -> reason ->
 * (high risk) two-step confirmation -> the effect, its audit row and its view log in ONE transaction.
 */
export async function runAdmin(deps: Deps, who: { userId: number; via: Via }, req: AdminRequest): Promise<AdminResponse> {
  const { sql } = deps;
  const role = await roleOf(sql, who.userId);
  if (!role) throw new ApiError(403, 'FORBIDDEN');
  const deny = async (attempted: string) => {
    // only people who ARE staff leave a trace: a stranger hammering the endpoint must not be able to fill the audit log
    await audit(sql, who.userId, 'admin.denied', null, { attempted, role, via: who.via }, req.trace ?? null);
    throw new ApiError(403, 'FORBIDDEN');
  };
  // the bot's channel belongs to the owner alone, whatever the bot claims (ARCHA.30: owner-only through OWNER_CHAT_ID)
  if (who.via === 'bot' && role !== 'owner') return deny(req.name ?? 'confirm');
  const [thr] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`admin:${who.userId}`}, 60, ${ADMIN_CALLS_PER_MINUTE}) as ok`;
  if (!thr!.ok) throw new ApiError(429, 'RATE_LIMITED');

  if (req.cancel) {
    if (!Token.safeParse(req.cancel).success) throw new ApiError(409, 'CONFIRM_INVALID');
    const r = await sql`update core.admin_pending set cancelled_at = now() where token = ${req.cancel}::uuid and actor_id = ${who.userId} and used_at is null and cancelled_at is null returning action`;
    if (r.length === 0) throw new ApiError(409, 'CONFIRM_INVALID');
    await audit(sql, who.userId, 'admin.cancel', ['admin_pending', req.cancel], { action: r[0]!.action, via: who.via }, req.trace ?? null);
    return { status: 'cancelled' };
  }

  let name = req.name; let rawInput: unknown = req.input ?? {}; let reason: string | null = req.reason ?? null; let token: string | null = null;
  if (req.confirm) {
    if (!Token.safeParse(req.confirm).success) throw new ApiError(409, 'CONFIRM_INVALID');
    // single use, bound to the person who prepared it, five minutes: all decided by one atomic update in the database
    const [p] = await sql<{ action: string; params: unknown; reason: string | null }[]>`select action, params, reason from core.admin_consume_pending(${req.confirm}::uuid, ${who.userId})`;
    if (!p || (req.name && req.name !== p.action)) throw new ApiError(409, 'CONFIRM_INVALID');
    name = p.action; rawInput = p.params; reason = p.reason; token = req.confirm;
  }
  const action: AdminAction | undefined = name ? ACTIONS.get(name) : undefined;
  if (!action) throw new ApiError(404, 'UNKNOWN_ACTION');
  if (!action.roles.includes(role)) return deny(action.name);
  const parsed = action.input.safeParse(rawInput);
  if (!parsed.success) throw new ApiError(400, 'INVALID_BODY');
  if (action.risk !== 'low') {
    const r = Reason.safeParse(reason);
    if (!r.success) throw new ApiError(400, 'REASON_REQUIRED');
    reason = r.data;
  }

  if (token === null && (action.risk === 'high' || (action.risk === 'medium' && req.prepare === true))) {
    const [p] = await sql<{ token: string; expires_at: Date }[]>`
      insert into core.admin_pending(actor_id, action, params, reason) values (${who.userId}, ${action.name}, ${sql.json(parsed.data as never)}, ${reason}) returning token, expires_at`;
    await audit(sql, who.userId, 'admin.prepare', ['admin_pending', p!.token], { action: action.name, risk: action.risk, via: who.via }, req.trace ?? null);
    return { status: 'pending', token: p!.token, expiresAt: p!.expires_at.toISOString(), action: action.name, risk: action.risk, preview: parsed.data };
  }

  try {
    const result = await dbCall(() => sql.begin(async (tx) => {
      const details: Record<string, unknown> = {};
      const ctx: AdminCtx = {
        sql: tx as unknown as Sql, deps, actor: { userId: who.userId, role }, via: who.via, reason, trace: req.trace ?? null, token, audit: details,
        async viewLog(kind, targetKind, targetId) {
          await tx`insert into core.admin_view_log(actor_id, role, kind, target_kind, target_id, reason, trace_id) values (${who.userId}, ${role}, ${kind}, ${targetKind}, ${targetId}, ${reason}, ${req.trace ?? null})`;
        },
        async limit(key, windowSeconds, max, n = 1) {
          for (let i = 0; i < n; i++) {
            const [r] = await tx<{ ok: boolean }[]>`select core.hit_rate_limit(${`adminlimit:${key}`}, ${windowSeconds}, ${max}) as ok`;
            if (!r!.ok) {
              // the alert is written outside this transaction (which is about to be rolled back); one alert per limit per window
              await alertOwners(sql, 'limit_hit', { action: action.name, actor: who.userId, limit: `${max}/${windowSeconds}s` }, `admin-limit:${key}:${Math.floor(Date.now() / 1000 / windowSeconds)}`).catch(() => {});
              throw new ApiError(429, 'LIMIT_REACHED');
            }
          }
        },
      };
      const out = await action.run(ctx, parsed.data);
      await audit(tx as unknown as Sql, who.userId, `admin.${action.name}`, action.target?.(parsed.data) ?? null,
        { via: who.via, risk: action.risk, reason, confirmed: token !== null, ...details }, req.trace ?? null);
      return out;
    }));
    return { status: 'done', action: action.name, result };
  } catch (e) {
    if (e instanceof ApiError && e.status < 500) throw e;
    await audit(sql, who.userId, 'admin.failed', null, { action: action.name, via: who.via, error: e instanceof LedgerError ? e.code : e instanceof Error ? e.name : 'unknown' }, req.trace ?? null).catch(() => {});
    return mapLedger(e);
  }
}
