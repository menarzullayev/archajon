import { createHmac } from 'node:crypto';
import type { HandlerCtx } from './scheduler.js';

export interface LedgerCredit { (r: { userId: number; delta: number; reason: 'achievement' | 'daily_marathon' | 'marathon_invites' | 'daily_gift' | 'daily_task'; ref: string; idempotencyKey: string }): Promise<{ duplicate: boolean }> }

export class LedgerHttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }
export interface LedgerRefund { (r: { userId: number; idempotencyKey: string }): Promise<{ credited: number; duplicate: boolean }> }

/** One signed POST to the ledger (D8: the worker never writes points itself, it asks the ledger). Signature: HMAC-SHA256 over `${timestamp}.${rawBody}`. */
async function signedPost(baseUrl: string, hmacKey: string, path: string, body: unknown, f: typeof fetch, now: () => number): Promise<Record<string, unknown>> {
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(now() / 1000));
  const res = await f(`${baseUrl}${path}`, {
    method: 'POST', body: raw, signal: AbortSignal.timeout(8_000),
    headers: { 'content-type': 'application/json', 'x-internal-timestamp': ts, 'x-internal-signature': createHmac('sha256', hmacKey).update(`${ts}.${raw}`).digest('hex') },
  });
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new LedgerHttpError(res.status, `ledger refused (HTTP ${res.status}${typeof j['error'] === 'string' ? ' ' + j['error'] : ''})`);
  return j;
}

export function httpLedgerCredit(baseUrl: string, hmacKey: string, f: typeof fetch = fetch, now: () => number = Date.now): LedgerCredit {
  return async (r) => ({ duplicate: (await signedPost(baseUrl, hmacKey, '/v1/entries', r, f, now))['duplicate'] === true });
}

/** POST /v1/spend/refund: gives back what spend `idempotencyKey` took. Asking twice is harmless (the ledger answers duplicate:true). */
export function httpLedgerRefund(baseUrl: string, hmacKey: string, f: typeof fetch = fetch, now: () => number = Date.now): LedgerRefund {
  return async (r) => {
    const j = await signedPost(baseUrl, hmacKey, '/v1/spend/refund', r, f, now);
    return { credited: typeof j['credited'] === 'number' ? j['credited'] : 0, duplicate: j['duplicate'] === true };
  };
}

/** core.pending_rewards kind -> ledger reason (the daily claims of ARCHA.51c are paid on this path when the API could not book them at once) */
const REASON_OF_KIND: Record<string, 'achievement' | 'daily_marathon' | 'marathon_invites' | 'daily_gift' | 'daily_task'> = { achievement: 'achievement', marathon: 'daily_marathon', marathon_invites: 'marathon_invites', daily_gift: 'daily_gift', daily_task: 'daily_task' };

export interface RewardsResult { paid: number; failed: number; total: number }

/**
 * Pays achievement and marathon prizes: read what core says is owed, credit it through the ledger (the key makes a repeat harmless),
 * mark it paid in core. One failing prize (for example the daily earn limit) does not stop the others; it is retried next run.
 */
export async function payRewards(c: HandlerCtx, limit = 200): Promise<RewardsResult> {
  if (!c.credit) throw new Error('LEDGER_URL / INTERNAL_HMAC_KEY not configured: rewards cannot be paid');
  const due = await c.port.query('core', 'select kind, user_id, ref, points, key from core.pending_rewards($1)', [limit]);
  let paid = 0, failed = 0;
  for (const r of due) {
    const kind = String(r['kind']);
    try {
      await c.credit({ userId: Number(r['user_id']), delta: Number(r['points']), reason: REASON_OF_KIND[kind] ?? 'achievement', ref: String(r['ref']), idempotencyKey: String(r['key']) });
      await c.port.query('core', 'select core.mark_reward_paid($1, $2, $3)', [kind, Number(r['user_id']), String(r['ref'])]);
      paid++;
    } catch (e) {
      failed++;
      c.log(`reward ${String(r['key'])} not paid: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
  }
  if (failed > 0 && paid === 0) throw new Error(`no reward could be paid (${failed} failed); see the log`);
  return { paid, failed, total: due.length };
}
