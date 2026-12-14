import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';

/** Account deletion (14-day grace, cancellable) and data export requests (migration 0011). Building the export file is the worker's job. */
export function registerAccount(app: Hono<AppEnv>, { sql, config }: Deps): void {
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

  // The file is written by the worker; the name comes from the database row of THIS user, never from the request.
  app.get('/v1/me/export/:id/download', async (c) => {
    const id = c.req.param('id') ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new ApiError(400, 'INVALID_ID');
    const [e] = await sql<{ status: string; asset_path: string | null; expired: boolean }[]>`
      select status, asset_path, (expires_at < now()) as expired from core.data_exports where id = ${id} and user_id = ${c.get('userId')}`;
    if (!e) throw new ApiError(404, 'NOT_FOUND');
    if (e.status === 'expired' || e.expired) throw new ApiError(410, 'EXPORT_EXPIRED');
    if (e.status !== 'ready' || !e.asset_path) throw new ApiError(409, 'NOT_READY');
    if (!config.MEDIA_DIR) throw new ApiError(503, 'NOT_CONFIGURED');
    if (!/^exports\/[0-9a-f-]{36}\.json$/.test(e.asset_path)) throw new ApiError(404, 'NOT_FOUND');
    const body = await readFile(join(config.MEDIA_DIR, e.asset_path)).catch(() => { throw new ApiError(404, 'NOT_FOUND'); });
    return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="archajon-export.json"', 'cache-control': 'no-store' } });
  });
}
