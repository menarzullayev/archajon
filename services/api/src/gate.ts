import type { Config } from './config.ts';
import type { Sql } from './db.ts';
import { ApiError } from './errors.ts';

/** The one definition of "this person accepted the terms and the privacy policy at the version the API requires": a SQL fragment for a query whose users table is aliased `u`. Used by the /v1 gate (app.ts) and the chat gate (routes/internal.ts). */
export const consentedSql = (sql: Sql, config: Pick<Config, 'CONSENT_TERMS_VERSION' | 'CONSENT_PRIVACY_VERSION'>) => sql`
  (select count(*) = 2 from core.user_consents_current k where k.user_id = u.id and k.granted
     and ((k.kind = 'terms' and k.version = ${config.CONSENT_TERMS_VERSION}) or (k.kind = 'privacy' and k.version = ${config.CONSENT_PRIVACY_VERSION})))`;

export interface GateRow { age_band: string | null; age_ok: boolean; consented: boolean; banned: boolean }

/** Refuses with the first thing a person is still missing (nothing missing = returns). The order is the same everywhere: age refusal, terms, age. */
export function assertGate(g: Pick<GateRow, 'age_band' | 'age_ok' | 'consented'>): void {
  if (g.age_band !== null && !g.age_ok) throw new ApiError(403, 'AGE_RESTRICTED');
  if (!g.consented) throw new ApiError(403, 'CONSENT_REQUIRED');
  if (g.age_band === null) throw new ApiError(403, 'AGE_REQUIRED');
}
