import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { mask } from '../mask.ts';
import { defineAction, type AdminCtx } from '../types.ts';

const UserId = z.strictObject({ userId: z.number().int().positive() });
const targetUser = (i: { userId: number }): [string, string] => ['user', String(i.userId)];
const exists = async (c: AdminCtx, id: number) => {
  const [u] = await c.sql<{ id: number }[]>`select id from core.users where id = ${id}`;
  if (!u) throw new ApiError(404, 'NOT_FOUND');
};
/** Nobody bans an administrator through the tools (an owner could lock the others out); roles change only through admin.role_set. */
const notStaff = async (c: AdminCtx, id: number) => {
  if (id === c.actor.userId) throw new ApiError(409, 'TARGET_IS_STAFF');
  const [s] = await c.sql`select 1 from core.admin_users where user_id = ${id}`;
  if (s) throw new ApiError(409, 'TARGET_IS_STAFF');
};
const trace = (c: AdminCtx) => (c.trace && c.trace.length >= 8 ? c.trace : null);

export const users = [
  defineAction({
    name: 'users.search', risk: 'low', roles: ['owner', 'moderator', 'support', 'finance'],
    input: z.strictObject({ q: z.string().trim().min(1).max(64) }),
    async run(c, i) {
      const q = i.q.replace(/^@/, '');
      const rows = await c.sql<{ id: number; first_name: string; username: string | null; banned_at: Date | null }[]>`
        select id, first_name, username, banned_at from core.users
        where deleted_at is null and (${/^\d{1,16}$/.test(q) ? c.sql`id = ${Number(q)}` : c.sql`lower(username) = ${q.toLowerCase()}`}) limit 10`;
      return { users: rows.map((r) => ({ id: r.id, name: mask(r.first_name), username: mask(r.username), banned: r.banned_at !== null })) };
    },
  }),
  defineAction({
    name: 'users.card', risk: 'low', roles: ['owner', 'moderator', 'support', 'finance'], input: UserId, target: targetUser,
    async run(c, i) {
      const [u] = await c.sql<Record<string, any>[]>`
        select u.id, u.first_name, u.username, u.language_code, u.region, u.country_code, u.age_band, u.created_at, u.last_seen_at, u.banned_at, u.deleted_at,
               (select count(*)::int from core.trees t where t.owner_id = u.id and t.deleted_at is null) as trees,
               (select count(*)::int from core.letters l where l.author_id = u.id) as letters,
               (select count(*)::int from core.moderation_actions m where m.subject_user_id = u.id) as moderation_actions,
               (select count(*)::int from core.user_reports r where r.target_kind = 'user' and r.target_id = u.id::text) as reports_against
        from core.users u where u.id = ${i.userId}`;
      if (!u) throw new ApiError(404, 'NOT_FOUND');
      return { id: u.id, name: mask(u.first_name), username: mask(u.username), language: u.language_code, region: u.region, country: u.country_code, ageBand: u.age_band, createdAt: u.created_at,
        lastSeenAt: u.last_seen_at, banned: u.banned_at !== null, deleted: u.deleted_at !== null, trees: u.trees, letters: u.letters, moderationActions: u.moderation_actions, reportsAgainst: u.reports_against };
    },
  }),
  defineAction({
    name: 'users.card_show', risk: 'medium', roles: ['owner', 'moderator', 'support'], input: UserId, target: targetUser, reveals: 'user_card',
    async run(c, i) {
      await c.viewLog('user_card', 'user', String(i.userId));   // BEFORE the data leaves
      const [u] = await c.sql<Record<string, any>[]>`select id, first_name, last_name, username, language_code, region, country_code, age_band, is_premium, referrer_id, created_at, banned_at from core.users where id = ${i.userId}`;
      if (!u) throw new ApiError(404, 'NOT_FOUND');
      const bans = await c.sql`select reason, starts_at, expires_at, lifted_at from core.user_bans where user_id = ${i.userId} order by id desc limit 10`;
      return { id: u.id, firstName: u.first_name, lastName: u.last_name, username: u.username, language: u.language_code, region: u.region, country: u.country_code, ageBand: u.age_band, premium: u.is_premium,
        referrerId: u.referrer_id, createdAt: u.created_at, banned: u.banned_at !== null, bans: bans.map((b) => ({ reason: b.reason, startsAt: b.starts_at, expiresAt: b.expires_at, liftedAt: b.lifted_at })) };
    },
  }),
  defineAction({
    name: 'users.ban', risk: 'medium', roles: ['owner', 'moderator'],
    input: z.strictObject({ userId: z.number().int().positive(), hours: z.number().int().min(1).max(24 * 365).nullable().default(null) }), target: targetUser,
    async run(c, i) {
      await exists(c, i.userId); await notStaff(c, i.userId);
      await c.limit(`ban:${c.actor.userId}`, 3600, 50);   // ARCHA.30: 50 bans an hour per person
      const expires = i.hours === null ? null : new Date(Date.now() + i.hours * 3_600_000).toISOString();
      const [r] = await c.sql<{ id: number }[]>`select core.record_moderation(${c.actor.userId}, 'ban', 'user', ${String(i.userId)}, ${c.reason!}, null, ${expires}, ${trace(c)}) as id`;
      c.audit['hours'] = i.hours;
      return { actionId: r!.id, expiresAt: expires };
    },
  }),
  defineAction({
    name: 'users.unban', risk: 'medium', roles: ['owner', 'moderator'], input: UserId, target: targetUser,
    async run(c, i) {
      await exists(c, i.userId);
      const [r] = await c.sql<{ id: number }[]>`select core.record_moderation(${c.actor.userId}, 'unban', 'user', ${String(i.userId)}, ${c.reason!}, null, null, ${trace(c)}) as id`;
      return { actionId: r!.id };
    },
  }),
  defineAction({
    name: 'users.requests', risk: 'low', roles: ['owner', 'moderator', 'support'], input: z.strictObject({ limit: z.number().int().min(1).max(100).default(50) }),
    async run(c, i) {
      const deletions = await c.sql`select id, user_id, status, requested_at, grace_until from core.deletion_requests where status in ('grace','processing') order by grace_until limit ${i.limit}`;
      const exports = await c.sql`select id, user_id, status, requested_at from core.data_exports where status in ('requested','building','failed') order by requested_at limit ${i.limit}`;
      return {
        deletions: deletions.map((r) => ({ id: r.id, userId: r.user_id, status: r.status, requestedAt: r.requested_at, graceUntil: r.grace_until })),
        exports: exports.map((r) => ({ id: r.id, userId: r.user_id, status: r.status, requestedAt: r.requested_at })),
      };
    },
  }),
  defineAction({
    name: 'users.force_deletion', risk: 'high', roles: ['owner'], input: UserId, target: targetUser,
    async run(c, i) {
      const [r] = await c.sql<{ done: boolean }[]>`select core.process_deletion(${i.userId}, true) as done`;   // skips the 14-day grace: irreversible
      if (!r!.done) throw new ApiError(404, 'NOT_FOUND');
      return { deleted: true };
    },
  }),
  defineAction({
    name: 'users.force_export', risk: 'medium', roles: ['owner', 'support'], input: UserId, target: targetUser,
    async run(c, i) {
      await exists(c, i.userId);
      const [open] = await c.sql<{ id: string }[]>`select id from core.data_exports where user_id = ${i.userId} and status in ('requested','building') limit 1`;
      if (open) return { id: open.id, duplicate: true };
      const [r] = await c.sql<{ id: string }[]>`insert into core.data_exports(user_id) values (${i.userId}) returning id`;   // bypasses the one-a-day rule of core.request_export
      return { id: r!.id, duplicate: false };
    },
  }),
  defineAction({
    name: 'users.revoke_sessions', risk: 'medium', roles: ['owner', 'moderator', 'support'], input: UserId, target: targetUser,
    async run(c, i) {
      const r = await c.sql`update core.users set sessions_revoked_at = now() where id = ${i.userId} returning 1`;
      if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');
      return { revoked: true };
    },
  }),
];
