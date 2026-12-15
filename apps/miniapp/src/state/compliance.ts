import { resetOnboarding, setOnboarding, type AgeBand } from './onboarding.ts';

/**
 * The one place that records consent and age. Today it writes localStorage; when the API routes land
 * (docs/miniapp/API-GAPS.md) only these bodies change: call the route, then keep the local copy as the cache.
 * Under-13 is never stored (the stop screen promises it).
 */
export async function recordConsent(): Promise<void> { setOnboarding({ consent: true }); }
export async function recordAge(band: AgeBand): Promise<void> {
  if (band === 'u13') { resetOnboarding(); return; }
  setOnboarding({ age: band });
}
