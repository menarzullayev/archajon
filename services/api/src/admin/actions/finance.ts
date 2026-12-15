import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { alertOwners } from '../alerts.ts';
import { defineAction, type AdminCtx } from '../types.ts';

export const L = (c: AdminCtx) => {
  const l = c.deps.admin?.ledger;
  if (!l) throw new ApiError(503, 'NOT_CONFIGURED');
  return l;
};
/** One manual correction is at most this many points; the day's total is limited too (ADMIN_ADJUST_DAILY_LIMIT). */
export const ADJUST_MAX_POINTS = 500;
const Id = z.strictObject({ id: z.number().int().positive() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const finance = [
  defineAction({
    name: 'finance.refunds_list', risk: 'low', roles: ['owner', 'finance', 'support'],
    input: z.strictObject({ status: z.enum(['requested', 'approved', 'rejected', 'refund_pending', 'refunded', 'failed']).default('requested') }),
    async run(c, i) { return { requests: await L(c).refundRequests(i.status) }; },
  }),
  // approving gives real Stars back through Telegram: high risk. Rejecting only tells the user no: medium.
  defineAction({
    name: 'finance.refund_approve', risk: 'high', roles: ['owner', 'finance'], input: Id, target: (i) => ['refund_request', String(i.id)],
    async run(c, i) { return L(c).decideRefund(i.id, c.actor.userId, 'approve'); },
  }),
  defineAction({
    name: 'finance.refund_reject', risk: 'medium', roles: ['owner', 'finance'], input: Id, target: (i) => ['refund_request', String(i.id)],
    async run(c, i) { return L(c).decideRefund(i.id, c.actor.userId, 'reject'); },
  }),
  defineAction({
    name: 'finance.flags_list', risk: 'low', roles: ['owner', 'finance'], input: z.strictObject({ status: z.enum(['open', 'confirmed', 'dismissed']).default('open') }),
    // ARCHA.35: the marathon flags (core, counts only) travel with the ledger flags in one list
    async run(c, i) {
      const flags = await L(c).fraudFlags(i.status);
      const marathonFlags = await c.sql<{ id: number; marathonId: number; day: string; timezone: string; ownerId: number; reason: string; details: unknown; status: string; createdAt: Date }[]>`
        select f.id, f.marathon_id as "marathonId", m.day::text as day, m.timezone, f.owner_id as "ownerId", f.reason, f.details, f.status, f.created_at as "createdAt"
        from core.marathon_flags f join core.marathons m on m.id = f.marathon_id where f.status = ${i.status} order by f.id desc limit 200`;
      return { flags, marathonFlags };
    },
  }),
  // a marathon flag only ever flags: confirming or dismissing it records the decision (nobody is banned or paid by it)
  defineAction({
    name: 'finance.marathon_flag_review', risk: 'medium', roles: ['owner', 'finance'], input: z.strictObject({ id: z.number().int().positive(), status: z.enum(['confirmed', 'dismissed']) }),
    target: (i) => ['marathon_flag', String(i.id)],
    async run(c, i) {
      const [r] = await c.sql<{ id: number }[]>`
        update core.marathon_flags set status = ${i.status}, reviewed_by = ${c.actor.userId}, reviewed_at = now() where id = ${i.id} and status = 'open' returning id`;
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      c.audit['status'] = i.status;
      return { id: r.id, status: i.status };
    },
  }),
  defineAction({
    name: 'finance.flag_review', risk: 'medium', roles: ['owner', 'finance'], input: z.strictObject({ id: z.number().int().positive(), status: z.enum(['confirmed', 'dismissed']) }),
    target: (i) => ['fraud_flag', String(i.id)],
    async run(c, i) { return L(c).reviewFlag(i.id, c.actor.userId, i.status); },
  }),
  defineAction({
    name: 'finance.report_revenue', risk: 'low', roles: ['owner', 'finance', 'viewer'], input: z.strictObject({ from: day, to: day }).refine((r) => r.from <= r.to),
    async run(c, i) { return L(c).revenue(i.from, i.to); },
  }),
  defineAction({
    name: 'finance.report_subscriptions', risk: 'low', roles: ['owner', 'finance', 'viewer'], input: z.strictObject({}),
    async run(c) { return { subscriptions: await L(c).subscriptions() }; },
  }),
  // root action (ARCHA.30): owner only, two steps, a reason, a per-call cap and a daily total
  defineAction({
    name: 'finance.points_adjust', risk: 'high', roles: ['owner'],
    input: z.strictObject({ userId: z.number().int().positive(), amount: z.number().int().min(-ADJUST_MAX_POINTS).max(ADJUST_MAX_POINTS).refine((n) => n !== 0) }),
    target: (i) => ['user', String(i.userId)],
    async run(c, i) {
      const cap = c.deps.config.ADMIN_ADJUST_DAILY_LIMIT;
      await c.sql`select pg_advisory_xact_lock(hashtextextended('admin-adjust-day', 11))`;   // two adjustments cannot both slip under the daily total
      const [t] = await c.sql<{ total: number }[]>`
        select coalesce(sum(abs((details ->> 'amount')::int)), 0)::int as total from core.audit_log
        where action = 'admin.finance.points_adjust' and at >= date_trunc('day', now())`;
      if (t!.total + Math.abs(i.amount) > cap) {
        await alertOwners(c.deps.sql, 'limit_hit', { action: 'finance.points_adjust', actor: c.actor.userId, limit: `${cap}/day` }, `admin-limit:adjust:${new Date().toISOString().slice(0, 10)}`).catch(() => {});
        throw new ApiError(429, 'LIMIT_REACHED');
      }
      const r = await L(c).adjustPoints({ userId: i.userId, delta: i.amount, ref: `admin:${c.actor.userId}:${c.reason!.slice(0, 100)}`, key: `adminadj:${c.token!}` });
      c.audit['amount'] = i.amount;
      c.audit['balance'] = r.balance;
      return r;
    },
  }),
];
