import { LANGS, PRICES_VERSION } from '@archajon/shared';
import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction } from '../types.ts';
import { L } from './finance.ts';

const Code = z.string().regex(/^[A-Z0-9_-]{4,32}$/);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export const extras = [
  // numbers for the owner: live counts, the daily rollups the worker writes, and the funnel events (no person in any of them)
  defineAction({
    name: 'extras.owner_stats', risk: 'low', roles: ['owner', 'viewer'], input: z.strictObject({ days: z.number().int().min(1).max(90).default(7) }),
    async run(c, i) {
      const to = new Date(); const from = new Date(to.getTime() - i.days * 86_400_000);
      const [live] = await c.sql<Record<string, number>[]>`
        select (select count(*)::int from core.users where deleted_at is null) as users,
               (select count(*)::int from core.users where deleted_at is null and created_at >= date_trunc('day', now())) as new_today,
               (select count(*)::int from core.users where banned_at is not null) as banned,
               (select count(*)::int from core.trees where deleted_at is null) as trees`;
      const rollups = await c.sql`select * from core.admin_stats(${ymd(from)}, ${ymd(to)})`;
      const funnel = await c.sql`select * from core.admin_funnel(${from.toISOString()}, ${to.toISOString()})`;
      return {
        live: { users: live!['users'], newToday: live!['new_today'], banned: live!['banned'], trees: live!['trees'] },
        rollups: rollups.map((r) => ({ day: r.day, metric: r.metric, dim: r.dim, value: Number(r.value) })),
        funnel: funnel.map((f) => ({ name: f.name, events: Number(f.events), people: Number(f.people) })),
      };
    },
  }),
  defineAction({
    name: 'extras.promo_list', risk: 'low', roles: ['owner', 'finance'], input: z.strictObject({}),
    async run(c) { return { promos: await L(c).promos() }; },
  }),
  defineAction({
    name: 'extras.promo_create', risk: 'medium', roles: ['owner'],
    input: z.strictObject({ code: Code, rewardPoints: z.number().int().min(1).max(100), maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null), validDays: z.number().int().min(1).max(365).nullable().default(null) }),
    target: (i) => ['promo', i.code],
    async run(c, i) {
      const validTo = i.validDays === null ? null : new Date(Date.now() + i.validDays * 86_400_000).toISOString();
      return L(c).createPromo({ code: i.code, rewardPoints: i.rewardPoints, maxUses: i.maxUses, validTo, by: c.actor.userId });
    },
  }),
  defineAction({
    name: 'extras.promo_deactivate', risk: 'medium', roles: ['owner'], input: z.strictObject({ code: Code }), target: (i) => ['promo', i.code],
    async run(c, i) { return L(c).deactivatePromo(i.code, c.actor.userId); },
  }),
  // the only broadcast entry point: one a day, after the second confirmation (that is the approval). It writes an approved broadcast;
  // core.broadcast_tick delivers it in batches through the notification queue (quiet hours, 3 a day, /stop, notify_all). Audience is set when it is done.
  defineAction({
    name: 'extras.broadcast', risk: 'high', roles: ['owner'],
    input: z.strictObject({ text: z.string().trim().min(1).max(1000), lang: z.enum(LANGS).nullable().default(null) }), target: (i) => ['broadcast', i.lang ?? 'all'],
    async run(c, i) {
      await c.limit('broadcast', 86_400, 1);
      const [r] = await c.sql<{ broadcast_id: number; admin_broadcast_id: number }[]>`select broadcast_id, admin_broadcast_id from core.broadcast_create_approved(${c.actor.userId}, ${i.text}, ${i.lang})`;
      c.audit['broadcastId'] = r!.admin_broadcast_id;
      return { id: r!.admin_broadcast_id, status: 'approved' };
    },
  }),
  // The catalogue may only be made equal to the PRICES_VERSION this code was released with: a price change is a code change (packages/shared + docs/shared/prices.json), then this action applies it
  defineAction({
    name: 'extras.prices_apply', risk: 'high', roles: ['owner'], input: z.strictObject({ pricesVersion: z.string().min(1).max(32) }), target: (i) => ['prices', i.pricesVersion],
    async run(c, i) {
      if (i.pricesVersion !== PRICES_VERSION) throw new ApiError(409, 'PRICES_VERSION_MISMATCH');
      return L(c).syncPrices(PRICES_VERSION, c.actor.userId);
    },
  }),
];
