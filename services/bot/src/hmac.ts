import { createHmac, timingSafeEqual } from 'node:crypto';

/** HMAC over `${timestamp}.${rawBody}` (ARCHITECTURE.md rule 1); timestamp = unix seconds. */
export function signInternal(key: string, timestamp: string, rawBody: string): string {
  return createHmac('sha256', key).update(`${timestamp}.${rawBody}`).digest('hex');
}

export function signedHeaders(key: string, rawBody: string, nowMs = Date.now()): Record<string, string> {
  const ts = String(Math.floor(nowMs / 1000));
  return { 'content-type': 'application/json', 'x-internal-timestamp': ts, 'x-internal-signature': signInternal(key, ts, rawBody) };
}

export function verifyInternal(key: string, ts: string, sig: string, rawBody: string, nowMs = Date.now(), windowSec = 30): boolean {
  if (!/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(sig)) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > windowSec) return false;
  return timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(signInternal(key, ts, rawBody), 'hex'));
}

/** Constant-time string compare that does not leak length through an early return. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHmac('sha256', 'cmp').update(a).digest();
  const hb = createHmac('sha256', 'cmp').update(b).digest();
  return timingSafeEqual(ha, hb);
}
