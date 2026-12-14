import type { Hono } from 'hono';
import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { parseBody, parseQuery, type AppEnv, type Ctx, type Deps } from '../http.ts';

export const Action = z.strictObject({
  kind: z.enum(['warn', 'hide', 'remove', 'restore', 'ban', 'unban', 'dismiss']),
  targetKind: z.enum(['user', 'letter', 'tree', 'secret']),
  targetId: z.string().min(1).max(64),
  reason: z.string().trim().min(3).max(300),
  reportId: z.number().int().positive().optional(),
  expiresAt: z.iso.datetime().optional(),
});
export const Appeal = z.strictObject({ body: z.string().trim().min(10).max(1000) });
export const Decision = z.strictObject({ accept: z.boolean(), note: z.string().trim().max(500).optional() });
export const ListQuery = z.object({ status: z.enum(['open', 'accepted', 'rejected']).default('open'), limit: z.coerce.number().int().min(1).max(100).default(50) });
const idParam = (c: Ctx): number => {
  const r = z.coerce.number().int().positive().safeParse(c.req.param('id'));
  if (!r.success) throw new ApiError(400, 'INVALID_ID');
  return r.data;
};

/** Moderation decisions, appeals and report triage. Who may act is decided inside the database functions (owner / moderator). */
export function registerModeration(app: Hono<AppEnv>, { sql }: Deps): void {
  const requireStaff = async (c: Ctx) => {
    const [r] = await sql`select 1 from core.admin_users where user_id = ${c.get('userId')} and role in ('owner','moderator')`;
    if (!r) throw new ApiError(403, 'FORBIDDEN');
  };

  app.post('/v1/admin/moderation', async (c) => {
    const b = await parseBody(c, Action);
    const trace = c.req.header('x-request-id')?.slice(0, 64);
    const id = await dbCall(async () => (await sql<{ id: number }[]>`
      select core.record_moderation(${c.get('userId')}, ${b.kind}, ${b.targetKind}, ${b.targetId}, ${b.reason}, ${b.reportId ?? null}, ${b.expiresAt ?? null}, ${trace && trace.length >= 8 ? trace : null}) as id`)[0]!.id);
    return c.json({ id }, 201);
  });

  app.get('/v1/admin/reports', async (c) => {
    await requireStaff(c);
    const rows = await sql`select id, reporter_id, target_kind, target_id, reason, details, status, created_at from core.user_reports
                           where status in ('open','reviewing') order by id limit 100`;
    return c.json({ reports: rows.map((r) => ({ id: r.id, reporterId: r.reporter_id, targetKind: r.target_kind, targetId: r.target_id, reason: r.reason, details: r.details, status: r.status, createdAt: r.created_at })) });
  });

  app.get('/v1/admin/appeals', async (c) => {
    await requireStaff(c);
    const q = parseQuery(c, ListQuery);
    const rows = await sql`select a.id, a.action_id, a.user_id, a.body, a.status, a.created_at, m.kind as action_kind, m.reason as action_reason
                           from core.moderation_appeals a join core.moderation_actions m on m.id = a.action_id
                           where a.status = ${q.status} order by a.id limit ${q.limit}`;
    return c.json({ appeals: rows.map((r) => ({ id: r.id, actionId: r.action_id, userId: r.user_id, body: r.body, status: r.status, createdAt: r.created_at, actionKind: r.action_kind, actionReason: r.action_reason })) });
  });

  app.post('/v1/admin/appeals/:id/decision', async (c) => {
    const b = await parseBody(c, Decision);
    const id = idParam(c);
    await dbCall(() => sql`select core.decide_appeal(${id}, ${c.get('userId')}, ${b.accept}, ${b.note ?? null})`);
    return c.json({ id, status: b.accept ? 'accepted' : 'rejected' });
  });

  // what moderators did that affects the caller, with whether an appeal is still possible
  app.get('/v1/me/moderation', async (c) => {
    const rows = await sql`select m.id, m.kind, m.target_kind, m.reason, m.expires_at, m.created_at, a.status as appeal_status
                           from core.moderation_actions m left join core.moderation_appeals a on a.action_id = m.id
                           where m.subject_user_id = ${c.get('userId')} and m.kind in ('warn','hide','remove','ban') order by m.id desc limit 50`;
    return c.json({ actions: rows.map((r) => ({ id: r.id, kind: r.kind, targetKind: r.target_kind, reason: r.reason, expiresAt: r.expires_at, createdAt: r.created_at, appealStatus: r.appeal_status })) });
  });

  app.post('/v1/moderation/:id/appeal', async (c) => {
    const b = await parseBody(c, Appeal);
    const id = idParam(c);
    const appealId = await dbCall(async () => (await sql<{ id: number }[]>`select core.file_appeal(${id}, ${c.get('userId')}, ${b.body}) as id`)[0]!.id);
    return c.json({ id: appealId, status: 'open' }, 201);
  });
}
