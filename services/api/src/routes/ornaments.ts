import type { Hono } from 'hono';
import { z } from 'zod';
import { ORNAMENT_BRANCHES, ORNAMENT_COLORS, ORNAMENT_SLOTS } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';

// decision (2026-12-21): a friend hangs one ornament per answer on a free slot; the colour comes from a fixed palette
export const PlaceBody = z.object({
  slot: z.number().int().min(0).max(ORNAMENT_SLOTS - 1),
  branch: z.number().int().min(0).max(ORNAMENT_BRANCHES - 1),
  color: z.enum(ORNAMENT_COLORS),
}).strict();

const PLACE_ERRORS: Record<string, [403 | 404 | 409, string]> = {
  NO_TREE: [404, 'NOT_FOUND'],
  NOT_GUESSED: [403, 'NOT_GUESSED'],
  ALREADY_PLACED: [409, 'ALREADY_PLACED'],
  SLOT_TAKEN: [409, 'SLOT_TAKEN'],
};

export function registerOrnaments(app: Hono<AppEnv>, { sql }: Deps): void {
  app.put('/v1/trees/:id/ornament', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, PlaceBody);
    const [{ result } = { result: 'NO_TREE' }] = await sql<{ result: string }[]>`select core.place_ornament(${id}, ${uid}, ${b.slot}, ${b.branch}, ${b.color}) as result`;
    if (result !== 'ok') {
      const [status, code] = PLACE_ERRORS[result] ?? [409, 'NOT_PLACED'] as const;
      throw new ApiError(status, code);
    }
    return c.json({ treeId: id, slot: b.slot, branch: b.branch, color: b.color }, 201);
  });

  app.delete('/v1/trees/:id/ornament', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const [{ removed } = { removed: false }] = await sql<{ removed: boolean }[]>`select core.remove_ornament(${id}, ${uid}) as removed`;
    return c.json({ removed });
  });
}
