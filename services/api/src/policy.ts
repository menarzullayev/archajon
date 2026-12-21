// Country policy and purchase age (owner decision G17 / G10): one place that says what a person may do in their country.
import { ApiError } from './errors.ts';

export type CountryMode = 'allowed' | 'limited' | 'blocked';
export const COUNTRY_MODES: readonly CountryMode[] = ['allowed', 'limited', 'blocked'];

/** The routes that take Stars (an invoice is made): a limited country and a person under the purchase age may not start one. */
export const PURCHASE_PATH = /^\/v1\/(invoices|looks\/invoice|letters\/unlock-all-invoice|letters\/[0-9]+\/unlock-invoice)$/;

/** The refusal for one request, or null when the request may go on. Blocked refuses everything the gate guards; limited refuses only purchases. */
export function policyRefusal(p: { mode: CountryMode; purchaseOk: boolean }, method: string, path: string): ApiError | null {
  if (p.mode === 'blocked') return new ApiError(403, 'COUNTRY_BLOCKED');
  if (method !== 'POST' || !PURCHASE_PATH.test(path)) return null;
  if (p.mode === 'limited') return new ApiError(403, 'COUNTRY_LIMITED');
  if (!p.purchaseOk) return new ApiError(403, 'AGE_PURCHASE');
  return null;
}
