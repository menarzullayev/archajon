import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from './errors.ts';
import type { Ctx } from './http.ts';

export const WINDOW_SEC = 30;
const sign = (key: string, ts: string, raw: string) => createHmac('sha256', key).update(`${ts}.${raw}`).digest('hex');

/** `${timestamp}.${rawBody}` HMAC, 30 s window (ARCHITECTURE.md rule 1). Used by the bot; never by the Mini App. */
export function verifiedInternal(key: string, c: Ctx, raw: string, nowMs: number): boolean {
  const ts = c.req.header('x-internal-timestamp') ?? ''; const sig = c.req.header('x-internal-signature') ?? '';
  if (!/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(sig) || Math.abs(nowMs / 1000 - Number(ts)) > WINDOW_SEC) return false;
  return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(sign(key, ts, raw), 'hex'));
}

/** Reads the raw body and refuses (401) unless it carries a valid internal signature. */
export async function internalBody(c: Ctx, key: string, nowMs: number): Promise<string> {
  const raw = await c.req.text();
  if (!verifiedInternal(key, c, raw, nowMs)) throw new ApiError(401, 'UNAUTHORIZED');
  return raw;
}
