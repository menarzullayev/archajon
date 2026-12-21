// Qurilmalar: the sign-ins of the caller (active ones) and "boshqa qurilmalardan chiqish" (every other active sign-in ends at once).
import type { Hono } from 'hono';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';

export function registerDevices(app: Hono<AppEnv>, deps: Deps): void {
  const { sql } = deps;
  app.get('/v1/me/sessions', async (c) => {
    const uid = c.get('userId');
    const current = c.get('sessionJti');
    const rows = await sql<{ jti: string; platform: string | null; issued_at: Date; expires_at: Date }[]>`
      select jti, platform, issued_at, expires_at from core.user_sessions
       where user_id = ${uid} and revoked_at is null and expires_at > now()
       order by issued_at desc, jti limit 20`;
    return c.json({ sessions: rows.map((r) => ({ id: r.jti, platform: r.platform, issuedAt: r.issued_at, expiresAt: r.expires_at, current: r.jti === current })) });
  });

  app.post('/v1/me/sessions/revoke-others', async (c) => {
    const uid = c.get('userId');
    const current = c.get('sessionJti');
    // a token from before this list has no session row to keep: nothing is revoked, the person signs in again
    if (current === null) throw new ApiError(409, 'SESSION_NOT_TRACKED');
    const rows = await sql<{ jti: string }[]>`
      update core.user_sessions set revoked_at = now()
       where user_id = ${uid} and jti <> ${current}::uuid and revoked_at is null and expires_at > now()
      returning jti`;
    return c.json({ revoked: rows.length });
  });
}
