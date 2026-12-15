import { createHmac } from 'node:crypto';
import { FunnelEvents, funnelEventName, type FunnelEventName, type FunnelProps } from '@archajon/shared';
import type { Sql } from './db.ts';

/** The analytics id of a user: HMAC(ANON_PEPPER, "funnel:<id>"). One-way, stable, and not the Telegram id. */
export const funnelHash = (pepper: string, userId: number): string => createHmac('sha256', pepper).update(`funnel:${userId}`).digest('hex');

/**
 * Writes one ARCHA.32 funnel event (anonymised id, versioned name, schema-checked props, no personal data) through core.track_event.
 * Returns false (and writes nothing) when ANON_PEPPER is not configured. Throws on invalid props: callers on the user's request path use trackSafe.
 */
export async function track<T extends FunnelEventName>(sql: Sql, pepper: string | undefined, userId: number, name: T, props: FunnelProps<T>): Promise<boolean> {
  if (!pepper) return false;
  const checked = FunnelEvents[name].parse(props);
  await sql`select core.track_event(${funnelHash(pepper, userId)}, ${funnelEventName(name)}, ${sql.json(checked as never)})`;
  return true;
}

/** Analytics must never break a user action: any failure is swallowed (class name only is logged). */
export async function trackSafe<T extends FunnelEventName>(sql: Sql, pepper: string | undefined, userId: number, name: T, props: FunnelProps<T>): Promise<void> {
  try { await track(sql, pepper, userId, name, props); } catch (e) { console.warn('funnel event not written', name, e instanceof Error ? e.name : 'unknown'); }
}
