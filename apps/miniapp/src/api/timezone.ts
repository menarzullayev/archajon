import { unwrap, type Api } from './client.ts';

/** The IANA zone of this device (Intl), or null when the platform does not say. */
export function deviceTimezone(): string | null {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}

let tried: string | null = null;
/** ARCHA.45: wishes open at the owner's local New Year midnight, so the device zone is saved with PUT /v1/me, but only when it differs from the saved one
 *  and only once per zone and app start (a refusal, e.g. TIMEZONE_LIMIT, is not retried in a loop). Never throws. Returns true when the server took it. */
export async function syncTimezone(api: Api, saved: string | undefined, device: string | null = deviceTimezone()): Promise<boolean> {
  if (!device || !saved || device === saved || tried === device) return false;
  tried = device;
  try { await unwrap(api.PUT('/v1/me', { body: { timezone: device } })); return true; } catch { return false; }
}
/** For tests: forget what was tried. */
export const resetTimezoneSync = () => { tried = null; };
