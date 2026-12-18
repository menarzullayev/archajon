import type { Sql } from './db.ts';
import { ApiError } from './errors.ts';
import type { LedgerClient } from './ledger-client.ts';

/** How long a process trusts the last read of `ui.maintenance` (the admin switch takes effect within this). */
export const MAINTENANCE_TTL_MS = 10_000;

/** Is the maintenance switch (core.app_config `ui.maintenance`, set from the admin panel) on? Cached; when the database cannot be read the last known value stands. */
export function maintenanceReader(sql: Sql, now: () => number, ttlMs = MAINTENANCE_TTL_MS): () => Promise<boolean> {
  let on = false;
  let readAt = -Infinity;
  return async () => {
    const age = now() - readAt;
    if (age >= 0 && age < ttlMs) return on;   // a clock that went backwards counts as expired
    readAt = now();   // a failed read is not retried every call either
    try {
      const [r] = await sql<{ v: unknown }[]>`select core.get_config('ui.maintenance') as v`;
      on = r?.v === true;
    } catch { /* keep the last known value */ }
    return on;
  };
}

/** Money only moves while maintenance is off: new Stars invoices, spending points and sending points answer 503 MAINTENANCE. Refunds, credits and reads are never blocked. */
export function guardLedger(ledger: LedgerClient, isOn: () => Promise<boolean>): LedgerClient {
  const blocked = new Set<PropertyKey>(['createInvoice', 'spend', 'transfer']);
  return new Proxy(ledger, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      const fn = (v as (...a: unknown[]) => unknown).bind(target);
      if (!blocked.has(prop)) return fn;
      return async (...args: unknown[]) => {
        if (await isOn()) throw new ApiError(503, 'MAINTENANCE');
        return fn(...args);
      };
    },
  });
}
