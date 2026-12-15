import { signedHeaders } from './hmac.js';

export type AdminResult =
  | { status: 'done'; action: string; result: any }
  | { status: 'pending'; token: string; expiresAt: string; action: string; risk: 'low' | 'medium' | 'high'; preview: Record<string, unknown> }
  | { status: 'cancelled' };
export interface AdminRequest { name?: string; input?: Record<string, unknown>; reason?: string; confirm?: string; prepare?: boolean; cancel?: string }

/** The API said no (or was not reachable): `code` is the API's error code (FORBIDDEN, LIMIT_REACHED, CONFIRM_INVALID ...) or UNAVAILABLE. */
export class AdminCallError extends Error {
  constructor(readonly status: number, readonly code: string) { super(`admin call failed: ${code}`); this.name = 'AdminCallError'; }
}

/** The bot never decides anything about admin power: it names the owner and the API checks the role, the matrix, the reason and the confirmation. */
export interface AdminPort { call(req: AdminRequest): Promise<AdminResult> }

export function httpAdmin(baseUrl: string, hmacKey: string, ownerId: number, fetchImpl: typeof fetch = fetch): AdminPort {
  return {
    async call(req) {
      const raw = JSON.stringify({ actor: ownerId, ...req });
      let res: Response;
      try {
        res = await fetchImpl(`${baseUrl}/internal/admin/actions`, { method: 'POST', headers: signedHeaders(hmacKey, raw), body: raw, signal: AbortSignal.timeout(20_000) });
      } catch { throw new AdminCallError(0, 'UNAVAILABLE'); }
      const j = (await res.json().catch(() => ({}))) as { error?: unknown; status?: unknown };
      if (!res.ok) throw new AdminCallError(res.status, typeof j.error === 'string' ? j.error : 'UNAVAILABLE');
      if (j.status !== 'done' && j.status !== 'pending' && j.status !== 'cancelled') throw new AdminCallError(502, 'UNAVAILABLE');
      return j as AdminResult;
    },
  };
}
