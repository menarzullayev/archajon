import type { Hono } from 'hono';
import { z } from 'zod';
import { ACTIONS } from '../admin/registry.ts';
import { roleOf, runAdmin } from '../admin/runner.ts';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';
import { internalBody } from '../internal-auth.ts';

/** One request shape for both channels. `input` is checked by the action's own schema inside the runner. */
export const AdminActionBody = z.strictObject({
  name: z.string().max(64).optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  reason: z.string().max(300).optional(),
  confirm: z.string().max(40).optional(),
  prepare: z.boolean().optional(),
  cancel: z.string().max(40).optional(),
});
export const InternalAdminBody = AdminActionBody.extend({ actor: z.number().int().positive() });

/**
 * Admin actions (ARCHA.30 A1). The role x action matrix lives in src/admin; this file is only the doors:
 *  - /v1/admin/actions: a Mini App / web-panel session (role from core.admin_users), any staff role the action allows;
 *  - /internal/admin/actions: the owner's bot (HMAC). The bot names the actor, the API still reads the role from the database and
 *    lets only an owner through this door, so a bot that is told lies cannot give anybody else more power.
 */
export function registerAdmin(app: Hono<AppEnv>, deps: Deps): void {
  const trace = (h: string | undefined) => (h && h.length >= 8 ? h.slice(0, 64) : undefined);

  app.get('/v1/admin/actions', async (c) => {
    const role = await roleOf(deps.sql, c.get('userId'));
    if (!role) throw new ApiError(403, 'FORBIDDEN');
    return c.json({ role, actions: [...ACTIONS.values()].filter((a) => a.roles.includes(role)).map((a) => ({ name: a.name, risk: a.risk, reveals: a.reveals ?? null })) });
  });

  app.post('/v1/admin/actions', async (c) => {
    const b = await parseBody(c, AdminActionBody);
    return c.json(await runAdmin(deps, { userId: c.get('userId'), via: 'session' }, { ...b, trace: trace(c.req.header('x-request-id')) }));
  });

  app.post('/internal/admin/actions', async (c) => {
    const raw = await internalBody(c, deps.config.INTERNAL_HMAC_KEY, deps.now());
    let b: z.infer<typeof InternalAdminBody>;
    try { b = InternalAdminBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    const { actor, ...req } = b;
    return c.json(await runAdmin(deps, { userId: actor, via: 'bot' }, { ...req, trace: trace(c.req.header('x-request-id')) }));
  });
}
