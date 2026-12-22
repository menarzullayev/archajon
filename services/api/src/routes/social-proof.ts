import type { Hono } from 'hono';
import { z } from 'zod';
import { LOAD_TEST_MIN_USER_ID, SOCIAL_CACHE_MS, createCachedValue } from '@archajon/shared';
import type { Sql } from 'postgres';
import type { AppEnv, Deps } from '../http.ts';

/** Idea 6: the counts behind the social proof on the tree-creation steps. Owner choices of REAL people only, never answers, no user ids. */
export const SocialProofBody = z.object({
  created: z.number().int().describe('Real personal trees made so far'),
  topics: z.record(z.string(), z.number().int()).describe('Real trees per topic'),
  designs: z.record(z.string(), z.number().int()).describe('Real trees per tree design'),
  looks: z.record(z.string(), z.record(z.string(), z.number().int())).describe('Real people per look category, per chosen look'),
});
export type SocialProof = z.infer<typeof SocialProofBody>;

/** The counts, straight from the tables (no cache). */
export async function loadSocialProof(sql: Sql): Promise<SocialProof> {
    const [created, topics, designs, looks] = await Promise.all([
      sql<{ n: number }[]>`select count(*)::int as n from core.trees where kind = 'personal' and deleted_at is null and owner_id < ${LOAD_TEST_MIN_USER_ID}`,
      sql<{ k: string; n: number }[]>`select topic as k, count(*)::int as n from core.trees where kind = 'personal' and deleted_at is null and owner_id < ${LOAD_TEST_MIN_USER_ID} group by topic`,
      sql<{ k: string; n: number }[]>`select design_id as k, count(*)::int as n from core.trees where kind = 'personal' and deleted_at is null and owner_id < ${LOAD_TEST_MIN_USER_ID} group by design_id`,
      sql<{ category: string; id: string; n: number }[]>`
        select e.key as category, e.value as id, count(*)::int as n
          from core.users u
          cross join lateral jsonb_each_text(case when jsonb_typeof(u.look) = 'object' then u.look else '{}'::jsonb end) e
         where u.id < ${LOAD_TEST_MIN_USER_ID}
         group by e.key, e.value`,
    ]);
    const looksOut: SocialProof['looks'] = {};
    for (const r of looks) (looksOut[r.category] ??= {})[r.id] = r.n;
    return {
      created: created[0]?.n ?? 0,
      topics: Object.fromEntries(topics.map((r) => [r.k, r.n])),
      designs: Object.fromEntries(designs.map((r) => [r.k, r.n])),
      looks: looksOut,
    };
}

/** Signed-in people only (the Mini App create steps); cached: the counts change slowly and the same answer goes to everyone. */
export function registerSocialProof(app: Hono<AppEnv>, { sql }: Deps): void {
  const cache = createCachedValue(() => loadSocialProof(sql), SOCIAL_CACHE_MS);
  app.get('/v1/social-proof', async (c) => c.json(await cache.get()));
}
