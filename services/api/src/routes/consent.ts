import type { Hono } from 'hono';
import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { trackSafe } from '../funnel.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';

export const CONSENT_KINDS = ['terms', 'privacy', 'marketing'] as const;
export const AGE_BANDS = ['under13', '13_15', '16_17', '18plus'] as const;

export const ConsentBody = z.strictObject({
  kind: z.enum(CONSENT_KINDS),
  /** the version of the text the person saw: it must be the one the server currently requires (GET /v1/me/consents), else CONSENT_VERSION_STALE */
  version: z.string().min(1).max(32),
  granted: z.boolean(),
});
export const AgeBody = z.strictObject({ band: z.enum(AGE_BANDS) });

/** ARCHA.32: consent (terms, privacy, marketing; versioned, append-only, revocable) and the age gate (under13 stores nothing identifying). */
export function registerConsent(app: Hono<AppEnv>, { sql, config }: Deps): void {
  const required = { terms: config.CONSENT_TERMS_VERSION, privacy: config.CONSENT_PRIVACY_VERSION, marketing: config.CONSENT_MARKETING_VERSION };

  app.get('/v1/me/consents', async (c) => {
    const uid = c.get('userId');
    const rows = await sql<{ kind: (typeof CONSENT_KINDS)[number]; version: string; granted: boolean; at: Date }[]>`
      select kind, version, granted, at from core.user_consents_current where user_id = ${uid}`;
    const consents = { terms: null, privacy: null, marketing: null } as Record<(typeof CONSENT_KINDS)[number], { version: string; granted: boolean; at: Date } | null>;
    for (const r of rows) consents[r.kind] = { version: r.version, granted: r.granted, at: r.at };
    const [u] = await sql<{ age_band: string | null; age_ok: boolean }[]>`select age_band, core.age_ok(id) as age_ok from core.users where id = ${uid}`;
    const ok = (k: 'terms' | 'privacy') => consents[k]?.granted === true && consents[k]!.version === required[k];
    return c.json({ required, consents, accepted: ok('terms') && ok('privacy'), age: { band: u?.age_band ?? null, allowed: u?.age_ok ?? false } });
  });

  app.post('/v1/me/consents', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, ConsentBody);
    if (b.version !== required[b.kind]) throw new ApiError(409, 'CONSENT_VERSION_STALE');
    const [r] = await dbCall(() => sql<{ consent_id: string; created: boolean }[]>`
      select consent_id, created from core.record_consent(${uid}, ${b.kind}, ${b.version}, ${b.granted}, 'miniapp', (select language_code from core.users where id = ${uid}))`);
    if (r!.created && b.granted) await trackSafe(sql, config.ANON_PEPPER, uid, 'consent_given', { kind: b.kind });
    return c.json({ id: Number(r!.consent_id), created: r!.created }, 201);
  });

  // The person declares an age band once. under13: the account is wiped on the spot (core.declare_age) and the session dies.
  app.put('/v1/me/age', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, AgeBody);
    const [r] = await dbCall(() => sql<{ result: 'ok' | 'same' | 'locked' | 'blocked' }[]>`select core.declare_age(${uid}, ${b.band}) as result`);
    if (r!.result === 'locked') throw new ApiError(409, 'AGE_ALREADY_SET');
    if (r!.result === 'blocked') return c.json({ band: b.band, allowed: false, blocked: true });
    const [a] = await sql<{ ok: boolean }[]>`select core.age_ok(${uid}) as ok`;
    if (r!.result === 'ok') await trackSafe(sql, config.ANON_PEPPER, uid, 'age_band', { band: b.band });
    return c.json({ band: b.band, allowed: a!.ok, blocked: false });
  });
}
