import type { Hono } from 'hono';
import type { AppEnv, Deps } from '../http.ts';

/** B4 item 4: the caller's country rule (mode, minimum ages and the feature switches) from core.country_rule / core.feature_allowed. */
export const POLICY_FEATURES = ['create_tree', 'answer', 'gifts'] as const;

export function registerPolicy(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/me/policy', async (c) => {
    const uid = c.get('userId');
    const [u] = await sql<{ country_code: string | null }[]>`select country_code from core.users where id = ${uid}`;
    const [rule] = await sql<{ mode: string; min_age: number; purchase_min_age: number }[]>`
      select mode, min_age, purchase_min_age from core.country_rule(${u?.country_code ?? null})`;
    const feats = await sql<{ f: string; ok: boolean }[]>`
      select f, core.feature_allowed(${uid}, f) as ok from unnest(${POLICY_FEATURES as unknown as string[]}::text[]) f`;
    return c.json({
      country: u?.country_code ?? null,
      mode: rule?.mode ?? 'allowed',
      minAge: rule?.min_age ?? 13,
      purchaseMinAge: rule?.purchase_min_age ?? 16,
      features: Object.fromEntries(feats.map((r) => [r.f, r.ok])),
    });
  });
}
