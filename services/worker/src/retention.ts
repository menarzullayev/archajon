import type { HandlerCtx } from './scheduler.js';

/** A retention window from core.app_config; falls back to the default when core is not reachable or the value is not a sane number (>= 1 day). */
export async function windowDays(c: HandlerCtx, key: string, fallback: number): Promise<number> {
  try {
    const v = (await c.port.query('core', 'select core.get_config($1) as v', [key]))[0]?.['v'];
    return typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : fallback;
  } catch {
    return fallback;
  }
}

export async function purge(c: HandlerCtx, schema: 'jobs' | 'bot' | 'ledger' | 'analytics', fn: string, settings: [key: string, fallback: number][]): Promise<unknown> {
  const days = await Promise.all(settings.map(([k, d]) => windowDays(c, k, d)));
  const params = days.map((_, i) => `$${i + 1}`).join(', ');
  return c.port.query(schema, `select * from ${fn}(${params})`, days);
}
