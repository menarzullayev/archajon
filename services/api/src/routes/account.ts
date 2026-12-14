import type { Hono } from 'hono';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';

/** Account deletion (14-day grace, cancellable) and data export requests (migration 0011). Building the export file is the worker's job. */
export function registerAccount(app: Hono<AppEnv>, { sql }: Deps): void {
  app.post('/v1/me/deletion', async (c) => {
    const uid = c.get('userId');
    const id = await dbCall(async () => (await sql<{ id: number }[]>`select core.request_deletion(${uid}) as id`)[0]!.id);
    const [r] = await sql<{ grace_until: Date }[]>`select grace_until from core.deletion_requests where id = ${id}`;
    return c.json({ id, status: 'grace', graceUntil: r!.grace_until }, 202);
  });

  app.get('/v1/me/deletion', async (c) => {
    const [r] = await sql<{ id: number; status: string; requested_at: Date; grace_until: Date }[]>`
      select id, status, requested_at, grace_until from core.deletion_requests where user_id = ${c.get('userId')} order by id desc limit 1`;
    if (!r) return c.json({ status: 'none' });
    return c.json({ id: r.id, status: r.status, requestedAt: r.requested_at, graceUntil: r.grace_until });
  });

  app.delete('/v1/me/deletion', async (c) => {
    const [r] = await sql<{ ok: boolean }[]>`select core.cancel_deletion(${c.get('userId')}) as ok`;
    if (!r!.ok) throw new ApiError(404, 'NOT_FOUND');   // nothing to cancel: no request, or the grace period is over
    return c.json({ cancelled: true });
  });

  app.post('/v1/me/export', async (c) => {
    const id = await dbCall(async () => (await sql<{ id: string }[]>`select core.request_export(${c.get('userId')}) as id`)[0]!.id);
    return c.json({ id, status: 'requested' }, 202);
  });

  app.get('/v1/me/export', async (c) => {
    const rows = await sql<{ id: string; status: string; requested_at: Date; ready_at: Date | null; expires_at: Date | null }[]>`
      select id, status, requested_at, ready_at, expires_at from core.data_exports where user_id = ${c.get('userId')} order by requested_at desc limit 10`;
    return c.json({ exports: rows.map((r) => ({ id: r.id, status: r.status, requestedAt: r.requested_at, readyAt: r.ready_at, expiresAt: r.expires_at })) });
  });
}
