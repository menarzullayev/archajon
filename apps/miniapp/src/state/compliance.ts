import { api } from '../api/index.ts';
import { ApiFailure } from '../api/errors.ts';
import { unwrap } from '../api/client.ts';
import { resetOnboarding, setOnboarding, type AgeBand } from './onboarding.ts';

/**
 * The one place that records consent and age. FLOWS-2: the API refuses everything else until both exist, so this calls the routes
 * (GET|POST /v1/me/consents, PUT /v1/me/age) and only then keeps the local copy as a cache. Under-13 is never stored locally
 * (the stop screen promises it); the server wipes the account on the spot.
 */
const API_BAND = { u13: 'under13', '13': '13_15', '16': '16_17', '18': '18plus' } as const;
const FROM_API: Record<string, Exclude<AgeBand, 'u13'> | undefined> = { '13_15': '13', '16_17': '16', '18plus': '18' };

/** Accepts terms + privacy at the version the server currently requires. */
export async function recordConsent(): Promise<void> {
  const { required } = await unwrap(api.GET('/v1/me/consents'));
  for (const kind of ['terms', 'privacy'] as const) await unwrap(api.POST('/v1/me/consents', { body: { kind, version: required[kind], granted: true } }));
  setOnboarding({ consent: true });
}

/** Declares the age band. Resolves with whether the person may use the app (false: under 13, or a band their country does not allow). */
export async function recordAge(band: AgeBand): Promise<boolean> {
  let r: { band: string; allowed: boolean; blocked: boolean };
  try {
    r = await unwrap(api.PUT('/v1/me/age', { body: { band: API_BAND[band] } }));
  } catch (e) {
    // another band was declared before (this device forgot it): the server's answer wins, it can never be changed from here
    if (!(e instanceof ApiFailure) || e.code !== 'AGE_ALREADY_SET') throw e;
    const s = await unwrap(api.GET('/v1/me/consents'));
    r = { band: s.age.band ?? '', allowed: s.age.allowed, blocked: false };
  }
  const local = FROM_API[r.band];
  if (r.blocked || !r.allowed || !local) { resetOnboarding(); return false; }
  setOnboarding({ age: local });
  return true;
}
