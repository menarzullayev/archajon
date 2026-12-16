import type { Hono } from 'hono';
import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Ctx, type Deps } from '../http.ts';
import { assertDeletable } from '../letters-core.ts';

const NumId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const numIdParam = (c: Ctx): number => {
  const r = NumId.safeParse(c.req.param('id'));
  if (!r.success) throw new ApiError(400, 'INVALID_ID');
  return r.data;
};
export const ReportBody = z.strictObject({
  targetKind: z.enum(['user', 'tree', 'letter', 'question', 'secret']),
  targetId: z.string().min(1).max(64),
  reason: z.enum(['spam', 'abuse', 'sexual', 'other']),
  details: z.string().trim().max(500).optional(),
});

/** Delete / restore (soft delete, migration 0013) of the caller's own trees, letters and guesses, and user reports. */
export function registerContent(app: Hono<AppEnv>, { sql }: Deps): void {
  const kinds: [string, string, (c: Ctx) => string][] = [
    ['trees', 'tree', treeIdParam],
    ['letters', 'letter', (c) => String(numIdParam(c))],
    ['guesses', 'guess', (c) => String(numIdParam(c))],
  ];
  for (const [path, kind, idOf] of kinds) {
    // 200 {deleted:false} means it was already deleted: repeating the call is safe
    app.delete(`/v1/${path}/:id`, async (c) => {
      const uid = c.get('userId');
      const id = idOf(c);
      if (kind === 'letter') await assertDeletable({ sql }, uid, Number(id));   // ARCHA.63: not an opened letter, not a letter to oneself
      const [r] = await dbCall(() => sql<{ ok: boolean }[]>`select core.soft_delete(${kind}, ${id}, ${uid}) as ok`);
      return c.json({ deleted: r!.ok });
    });
    app.post(`/v1/${path}/:id/restore`, async (c) => {
      const uid = c.get('userId');
      const id = idOf(c);
      const [r] = await dbCall(() => sql<{ ok: boolean }[]>`select core.restore_deleted(${kind}, ${id}, ${uid}) as ok`);
      return c.json({ restored: r!.ok });
    });
  }

  app.post('/v1/reports', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, ReportBody);
    const [r] = await dbCall(() => sql<{ id: number }[]>`
      insert into core.user_reports(reporter_id, target_kind, target_id, reason, details)
      values (${uid}, ${b.targetKind}, ${b.targetId}, ${b.reason}, ${b.details ?? null}) returning id`);
    return c.json({ id: r!.id }, 201);
  });
}
