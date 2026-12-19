import { ERRORS, type ErrorInfo } from '@archajon/shared/errors';
import type { Key } from '@archajon/shared/i18n/lazy';

/** An API answer that is not a 2xx. `code` is the `error` string of the body, or NETWORK when no answer came. */
export class ApiFailure extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

/** The shared i18n key for an error code; unknown codes get the generic internal-error text. */
export function errorKey(code: string): Key {
  if (code === 'NETWORK') return 'uiOfflineBody';
  return (ERRORS as Record<string, ErrorInfo | undefined>)[code]?.i18n ?? 'errInternal';
}
export const codeOf = (e: unknown): string => (e instanceof ApiFailure ? e.code : 'INTERNAL');
