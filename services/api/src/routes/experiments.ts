import type { Hono } from 'hono';
import type { AppEnv, Deps } from '../http.ts';

/** B4 item 3: the variants of the active experiments for the caller (sticky; see core.experiment_variant, migration 0072). */
export function registerExperiments(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/me/experiments', async (c) => {
    const uid = c.get('userId');
    const rows = await sql<{ key: string; variant: string | null }[]>`
      select e.key, core.experiment_variant(e.key, ${uid}) as variant from core.experiments e where e.active order by e.key`;
    return c.json({ experiments: Object.fromEntries(rows.map((r) => [r.key, r.variant])) });
  });
}
