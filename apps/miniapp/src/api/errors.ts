import { ERRORS, type ErrorInfo } from '@archajon/shared/errors';
import type { Key } from '@archajon/shared/i18n/lazy';

/** An API answer that is not a 2xx. `code` is the `error` string of the body, or NETWORK when no answer came. */
export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

/** The i18n key to show for an error code; unknown codes get the generic internal-error text. */
export function errorKey(code: string): Key {
  if (code === 'NETWORK') return 'uiOfflineBody';
  return (ERRORS as Record<string, ErrorInfo | undefined>)[code]?.i18n ?? 'errInternal';
}

/** What an error screen says: offline, maintenance (503 / not configured) or the code's shared text. */
export function errorView(e: unknown): { title: Key; body: Key } {
  const code = e instanceof ApiFailure ? e.code : 'INTERNAL';
  if (code === 'NETWORK') return { title: 'uiOfflineTitle', body: 'uiOfflineBody' };
  if (e instanceof ApiFailure && (e.status === 503 || code === 'NOT_CONFIGURED')) return { title: 'uiMaintenanceTitle', body: 'uiMaintenanceBody' };
  return { title: 'uiErrorTitle', body: errorKey(code) };
}
