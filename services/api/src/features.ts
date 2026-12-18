import type { FeatureSwitch } from '@archajon/shared';
import type { Sql } from './db.ts';
import { ApiError } from './errors.ts';

/** How long a process trusts the last read of the switches. */
export const FEATURES_TTL_MS = 10_000;

/** Is a kill switch on? One cached read of core.feature_flags (10 s). A missing row, an unreadable database or a clock that went backwards never turns a feature off: the last known state stands, and before the first successful read everything is on. */
export function featureReader(sql: Sql, now: () => number, ttlMs = FEATURES_TTL_MS): (key: FeatureSwitch) => Promise<boolean> {
  let off = new Set<string>();
  let readAt = -Infinity;
  return async (key) => {
    const age = now() - readAt;
    if (!(age >= 0 && age < ttlMs)) {
      readAt = now();
      try {
        const rows = await sql<{ key: string }[]>`select key from core.feature_flags where not enabled`;
        off = new Set(rows.map((r) => r.key));
      } catch { /* keep the last known state */ }
    }
    return !off.has(key);
  };
}

/** Refuses with 503 FEATURE_PAUSED while the switch is off (an app built without the reader has everything on). Call it BEFORE anything is charged or stored. */
export async function needFeature(d: { featureOn?: ((key: FeatureSwitch) => Promise<boolean>) | undefined }, key: FeatureSwitch): Promise<void> {
  if (d.featureOn && !(await d.featureOn(key))) throw new ApiError(503, 'FEATURE_PAUSED');
}
