import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction, type AdminCtx } from '../types.ts';

const trace = (c: AdminCtx) => (c.trace && c.trace.length >= 8 ? c.trace : null);
const LetterId = z.strictObject({ letterId: z.number().int().positive() });
/** A closed letter or its media may be read only while somebody has reported it (open or being reviewed): moderators are not a reading room. */
const reported = async (c: AdminCtx, letterId: number) => {
  const [r] = await c.sql`select 1 from core.user_reports where target_kind = 'letter' and target_id = ${String(letterId)} and status in ('open', 'reviewing') limit 1`;
  if (!r) throw new ApiError(403, 'NOT_REPORTED');
};

export const moderation = [
  defineAction({
    name: 'moderation.reports_list', risk: 'low', roles: ['owner', 'moderator'], input: z.strictObject({}),
    async run(c) {
      const rows = await c.sql`select id, reporter_id, target_kind, target_id, reason, left(details, 120) as details, status, created_at from core.user_reports where status in ('open', 'reviewing') order by id limit 100`;
      return { reports: rows.map((r) => ({ id: r.id, reporterId: r.reporter_id, targetKind: r.target_kind, targetId: r.target_id, reason: r.reason, details: r.details, status: r.status, createdAt: r.created_at })) };
    },
  }),
  defineAction({
    name: 'moderation.appeals_list', risk: 'low', roles: ['owner', 'moderator'], input: z.strictObject({ status: z.enum(['open', 'accepted', 'rejected']).default('open'), limit: z.number().int().min(1).max(100).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select a.id, a.action_id, a.user_id, left(a.body, 200) as body, a.status, a.created_at, m.kind as action_kind, m.reason as action_reason
        from core.moderation_appeals a join core.moderation_actions m on m.id = a.action_id where a.status = ${i.status} order by a.id limit ${i.limit}`;
      return { appeals: rows.map((r) => ({ id: r.id, actionId: r.action_id, userId: r.user_id, body: r.body, status: r.status, createdAt: r.created_at, actionKind: r.action_kind, actionReason: r.action_reason })) };
    },
  }),
  defineAction({
    name: 'moderation.appeal_decide', risk: 'medium', roles: ['owner', 'moderator'], input: z.strictObject({ id: z.number().int().positive(), accept: z.boolean() }), target: (i) => ['appeal', String(i.id)],
    async run(c, i) {
      await c.sql`select core.decide_appeal(${i.id}, ${c.actor.userId}, ${i.accept}, ${c.reason!})`;
      return { id: i.id, status: i.accept ? 'accepted' : 'rejected' };
    },
  }),
  defineAction({
    name: 'moderation.history', risk: 'low', roles: ['owner', 'moderator', 'support'],
    input: z.strictObject({ userId: z.number().int().positive().optional(), limit: z.number().int().min(1).max(100).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select id, kind, target_kind, target_id, subject_user_id, actor_id, reason, created_at from core.moderation_actions
        ${i.userId ? c.sql`where subject_user_id = ${i.userId}` : c.sql``} order by id desc limit ${i.limit}`;
      return { actions: rows.map((r) => ({ id: r.id, kind: r.kind, targetKind: r.target_kind, targetId: r.target_id, subjectUserId: r.subject_user_id, actorId: r.actor_id, reason: r.reason, createdAt: r.created_at })) };
    },
  }),
  defineAction({
    name: 'moderation.letter_show', risk: 'medium', roles: ['owner', 'moderator'], input: LetterId, target: (i) => ['letter', String(i.letterId)], reveals: 'closed_letter',
    async run(c, i) {
      await reported(c, i.letterId);
      await c.viewLog('closed_letter', 'letter', String(i.letterId));   // BEFORE the text leaves
      const [l] = await c.sql<{ id: number; tree_id: string; author_id: number; body: string; opens_at: Date; created_at: Date }[]>`select id, tree_id, author_id, body, opens_at, created_at from core.letters where id = ${i.letterId}`;
      if (!l) throw new ApiError(404, 'NOT_FOUND');
      return { id: l.id, treeId: l.tree_id, authorId: l.author_id, body: l.body, opensAt: l.opens_at, createdAt: l.created_at };
    },
  }),
  // the file itself stays in Telegram (only a file id is stored, and it is never handed out here): moderators get what is needed to judge and to ask Telegram-side tools
  defineAction({
    name: 'moderation.media_show', risk: 'medium', roles: ['owner', 'moderator'], input: LetterId, target: (i) => ['letter', String(i.letterId)], reveals: 'letter_media',
    async run(c, i) {
      await reported(c, i.letterId);
      await c.viewLog('letter_media', 'letter', String(i.letterId));
      const [m] = await c.sql<{ kind: string; duration_sec: number; bytes: number }[]>`select kind, duration_sec, bytes from core.letter_media where letter_id = ${i.letterId}`;
      if (!m) throw new ApiError(404, 'NOT_FOUND');
      return { letterId: i.letterId, kind: m.kind, durationSec: m.duration_sec, bytes: m.bytes };
    },
  }),
  defineAction({
    name: 'moderation.bulk_ban', risk: 'high', roles: ['owner', 'moderator'],
    input: z.strictObject({ userIds: z.array(z.number().int().positive()).min(2).max(100).refine((a) => new Set(a).size === a.length), hours: z.number().int().min(1).max(24 * 365).nullable().default(null) }),
    target: (i) => ['users', `${i.userIds.length}`],
    async run(c, i) {
      const staff = await c.sql<{ user_id: number }[]>`select user_id from core.admin_users where user_id = any(${i.userIds})`;
      if (staff.length > 0 || i.userIds.includes(c.actor.userId)) throw new ApiError(409, 'TARGET_IS_STAFF');
      const found = await c.sql<{ id: number }[]>`select id from core.users where id = any(${i.userIds})`;
      if (found.length !== i.userIds.length) throw new ApiError(404, 'NOT_FOUND');
      await c.limit(`ban:${c.actor.userId}`, 3600, 50, i.userIds.length);   // the same 50 an hour as single bans
      const expires = i.hours === null ? null : new Date(Date.now() + i.hours * 3_600_000).toISOString();
      for (const id of i.userIds) await c.sql`select core.record_moderation(${c.actor.userId}, 'ban', 'user', ${String(id)}, ${c.reason!}, null, ${expires}, ${trace(c)})`;
      c.audit['count'] = i.userIds.length;
      return { banned: i.userIds.length, expiresAt: expires };
    },
  }),
];
