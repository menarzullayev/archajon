import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction } from '../types.ts';
import { ADMIN_ROLES } from '../types.ts';

const Role = z.enum(ADMIN_ROLES);

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d));
const MAX_REPORT_DAYS = 366;

export const platform = [
  // marketing: starts, trees created and purchases per source code over a date range (Asia/Tashkent days, both ends inclusive). Aggregates only: no person is named.
  defineAction({
    name: 'marketing.sources_report', risk: 'low', roles: ['owner', 'finance', 'viewer'],
    input: z.strictObject({ from: day, to: day }).refine((r) => r.from <= r.to && (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 < MAX_REPORT_DAYS),
    async run(c, i) {
      const rows = await c.sql<{ source: string; starts: string; trees: string; purchases: string; stars: string }[]>`select * from core.source_report(${i.from}::date, ${i.to}::date)`;
      return { from: i.from, to: i.to, sources: rows.map((r) => ({ source: r.source, starts: Number(r.starts), trees: Number(r.trees), purchases: Number(r.purchases), stars: Number(r.stars) })) };
    },
  }),
  // who looked at what: readable by the owner only, never editable
  defineAction({
    name: 'admin.view_log', risk: 'low', roles: ['owner'],
    input: z.strictObject({ actorId: z.number().int().positive().optional(), kind: z.enum(['user_card', 'support_ticket', 'closed_letter', 'letter_media']).optional(), limit: z.number().int().min(1).max(200).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select id, at, actor_id, role, kind, target_kind, target_id, reason from core.admin_view_log
        where (${i.actorId ?? null}::bigint is null or actor_id = ${i.actorId ?? null}) and (${i.kind ?? null}::text is null or kind = ${i.kind ?? null}) order by id desc limit ${i.limit}`;
      return { entries: rows.map((r) => ({ id: Number(r.id), at: r.at, actorId: Number(r.actor_id), role: r.role, kind: r.kind, targetKind: r.target_kind, targetId: r.target_id, reason: r.reason })) };
    },
  }),
  defineAction({
    name: 'admin.audit', risk: 'low', roles: ['owner'], input: z.strictObject({ limit: z.number().int().min(1).max(200).default(50), actorId: z.number().int().positive().optional(), action: z.string().regex(/^admin\.[a-z_]+(\.[a-z_]+)?$/).max(80).optional() }),
    async run(c, i) {
      // UI-GAPS 3.3: optional filters on who did it and what (exact admin action name); without them the same newest-first list as before
      const rows = await c.sql`select id, at, actor_id, action, target_kind, target_id, details from core.audit_log where action like 'admin.%'
        ${i.actorId === undefined ? c.sql`` : c.sql`and actor_id = ${i.actorId}`} ${i.action === undefined ? c.sql`` : c.sql`and action = ${i.action}`} order by at desc, id desc limit ${i.limit}`;
      return { entries: rows.map((r) => ({ id: Number(r.id), at: r.at, actorId: r.actor_id === null ? null : Number(r.actor_id), action: r.action, targetKind: r.target_kind, targetId: r.target_id, details: r.details })) };
    },
  }),
  defineAction({
    name: 'admin.roles_list', risk: 'low', roles: ['owner'], input: z.strictObject({}),
    async run(c) {
      const rows = await c.sql`select user_id, role, granted_by, granted_at from core.admin_users order by granted_at, user_id`;
      return { admins: rows.map((r) => ({ userId: Number(r.user_id), role: r.role, grantedBy: r.granted_by === null ? null : Number(r.granted_by), grantedAt: r.granted_at })) };
    },
  }),
  // giving a role is a root action (ARCHA.30): owner only, two steps, 5 minutes
  defineAction({
    name: 'admin.role_set', risk: 'high', roles: ['owner'], input: z.strictObject({ userId: z.number().int().positive(), role: Role }), target: (i) => ['user', String(i.userId)],
    async run(c, i) {
      const [u] = await c.sql`select 1 from core.users where id = ${i.userId} and deleted_at is null`;
      if (!u) throw new ApiError(404, 'NOT_FOUND');
      const [cur] = await c.sql<{ role: string }[]>`select role from core.admin_users where user_id = ${i.userId} for update`;
      if (cur?.role === 'owner' && i.role !== 'owner') {
        const [n] = await c.sql<{ n: number }[]>`select count(*)::int as n from core.admin_users where role = 'owner'`;
        if (n!.n <= 1) throw new ApiError(409, 'LAST_OWNER');
      }
      await c.sql`insert into core.admin_users(user_id, role, granted_by) values (${i.userId}, ${i.role}, ${c.actor.userId})
                  on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by, granted_at = now()`;
      c.audit['role'] = i.role;
      return { userId: i.userId, role: i.role };
    },
  }),
  defineAction({
    name: 'admin.role_remove', risk: 'high', roles: ['owner'], input: z.strictObject({ userId: z.number().int().positive() }), target: (i) => ['user', String(i.userId)],
    async run(c, i) {
      const [cur] = await c.sql<{ role: string }[]>`select role from core.admin_users where user_id = ${i.userId} for update`;
      if (!cur) throw new ApiError(404, 'NOT_FOUND');
      if (cur.role === 'owner') {
        const [n] = await c.sql<{ n: number }[]>`select count(*)::int as n from core.admin_users where role = 'owner'`;
        if (n!.n <= 1) throw new ApiError(409, 'LAST_OWNER');
      }
      await c.sql`delete from core.admin_users where user_id = ${i.userId}`;
      return { userId: i.userId, removed: true };
    },
  }),
  // what the owner's bot asks every minute: what is new since the last time (the bot keeps the cursors)
  defineAction({
    name: 'inbox.poll', risk: 'low', roles: ['owner'],
    input: z.strictObject({ refund: z.number().int().min(0).default(0), flag: z.number().int().min(0).default(0), contentReport: z.number().int().min(0).default(0), failedSeen: z.array(z.string().max(120)).max(100).default([]) }),
    async run(c, i) {
      const l = c.deps.admin?.ledger;
      const refunds = l ? (await l.refundRequests('requested').catch(() => [])).filter((r) => r.id > i.refund) : [];
      const flags = l ? (await l.fraudFlags('open').catch(() => [])).filter((f) => f.id > i.flag) : [];
      const reports = await c.sql`select id, target_kind, question_id, text_key, job_id, lang, reason from core.content_reports where status = 'new' and id > ${i.contentReport} order by id limit 20`;
      const failed = (await c.sql`select * from core.admin_schedules()`).filter((s) => s.last_status === 'failed')
        .map((s) => ({ key: `${s.name}@${new Date(s.last_run_at as Date).toISOString()}`, name: s.name as string, lastError: (s.last_error ?? null) as string | null }))
        .filter((s) => !i.failedSeen.includes(s.key));
      return {
        refunds: refunds.map((r) => ({ id: r.id, userId: r.userId, chargeId: r.telegramChargeId, reason: r.reason ? r.reason.slice(0, 120) : null })),
        flags: flags.map((f) => ({ id: f.id, userId: f.userId, kind: f.kind, score: f.score })),
        contentReports: reports.map((r) => ({ id: Number(r.id), targetKind: r.target_kind, questionId: r.question_id, textKey: r.text_key, jobId: r.job_id, lang: r.lang, reason: r.reason })),
        failedSchedules: failed,
      };
    },
  }),
  defineAction({
    name: 'inbox.summary', risk: 'low', roles: ['owner'], input: z.strictObject({}),
    async run(c) {
      const l = c.deps.admin?.ledger; const b = c.deps.admin?.bot;
      const [n] = await c.sql<Record<string, number>[]>`
        select (select count(*)::int from core.users where created_at >= now() - interval '24 hours') as new_users,
               (select count(*)::int from core.content_reports where status = 'new') as content_reports,
               (select count(*)::int from core.moderation_appeals where status = 'open') as appeals,
               (select count(*)::int from core.user_reports where status in ('open','reviewing')) as reports,
               (select count(*)::int from core.admin_schedules() where last_status = 'failed') as failed_schedules`;
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      const revenue = l ? await l.revenue(yesterday, yesterday).catch(() => null) : null;
      // W4 (ARCHA.47): the daily report. Core numbers come from one SQL function (counts only); money comes from the ledger (calendar days: yesterday and today vs everything since the start)
      // the snapshot the worker computed today-or-earlier (0088); a live scan here took minutes and timed out the owner's summary
      const [rep] = await c.sql<{ r: Record<string, unknown> | null }[]>`select core.daily_report_latest() as r`;
      const today = new Date().toISOString().slice(0, 10);
      const sum = (rows: unknown[]) => { const r = rows as { stars: number; payments?: number; refunds?: number }[]; return { count: r.reduce((a, x) => a + (x.payments ?? x.refunds ?? 0), 0), stars: r.reduce((a, x) => a + x.stars, 0) }; };
      const money = l ? await Promise.all([l.revenue(yesterday, today), l.revenue('2026-01-01', today)]).then(([d, all]) => ({
        recent: sum(d.revenue), total: sum(all.revenue), refunds: sum(all.refunds), refundRequests: null as number | null }), () => null) : null;
      if (money && l) money.refundRequests = (await l.refundRequests('requested').catch(() => [])).length;
      return {
        report: rep?.r ? { ...rep.r, money } : null,
        newUsers: n!['new_users'], contentReports: n!['content_reports'], appeals: n!['appeals'], reports: n!['reports'], failedSchedules: n!['failed_schedules'],
        refundRequests: l ? (await l.refundRequests('requested').catch(() => [])).length : null, openFlags: l ? (await l.fraudFlags('open').catch(() => [])).length : null,
        openTickets: b ? (await b.tickets('open').catch(() => [])).length : null, revenue,
      };
    },
  }),
];
