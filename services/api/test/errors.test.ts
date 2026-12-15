import { describe, expect, it } from 'vitest';
import { DB_ERROR_MAP, dbCall } from '../src/db-errors.ts';
import { ApiError } from '../src/errors.ts';

const dbError = (message: string, code?: string) => Object.assign(new Error(message), code ? { code } : {});
const run = (e: unknown) => dbCall(() => Promise.reject(e));

describe('database error map', () => {
  it('every database error code maps to its HTTP status', async () => {
    const expected: Record<string, number> = {
      AJ_NOT_FOUND: 404, AJ_TARGET_NOT_FOUND: 404, AJ_APPEAL_NOT_FOUND: 404,
      AJ_FORBIDDEN: 403, AJ_NOT_MODERATOR: 403, AJ_APPEAL_FORBIDDEN: 403, AJ_REMOVED_BY_MODERATION: 403,
      AJ_RESTORE_EXPIRED: 410, AJ_APPEAL_WINDOW_CLOSED: 410,
      AJ_RESTORE_CONFLICT: 409, AJ_REPORT_NOT_OPEN: 409, AJ_APPEAL_NOT_APPEALABLE: 409, AJ_APPEAL_EXISTS: 409, AJ_APPEAL_ALREADY_DECIDED: 409,
      AJ_BAD_KIND: 400, AJ_BAD_MODERATION_TARGET: 400, AJ_EXPORT_RATE_LIMIT: 429,
      AJ_BAD_JOB: 400, AJ_JOB_KEY_REUSED: 409, AJ_BAD_TIMEZONE: 400, AJ_TIMEZONE_LIMIT: 429,
      AJ_ALREADY_CLAIMED: 409, AJ_CLAIM_TOO_SOON: 429, AJ_TASK_NOT_TODAY: 404, AJ_TASK_INCOMPLETE: 409, AJ_TREE_REQUIRED: 409, AJ_FEATURE_OFF: 404,
    };
    // the table above is the specification: nothing may be added to or dropped from the map without changing it
    expect(Object.fromEntries(Object.entries(DB_ERROR_MAP))).toEqual(expected);
    for (const [word, status] of Object.entries(expected)) {
      const e = await run(dbError(`${word}: something with a private value 12345`)).catch((x) => x);
      expect(e, word).toBeInstanceOf(ApiError);
      expect([e.status, e.code], word).toEqual([status, word.slice(3)]);
      expect(e.message, `${word}: the client-visible message is the bare code`).toBe(word.slice(3));
    }
    // Postgres class codes
    expect(await run(dbError('invalid input syntax for type uuid', '22P02')).catch((x) => [x.status, x.code])).toEqual([400, 'INVALID_ID']);
    expect(await run(dbError('duplicate key value violates unique constraint', '23505')).catch((x) => [x.status, x.code])).toEqual([409, 'ALREADY_EXISTS']);
  });

  it('unknown database errors stay a bare 500 (they are rethrown untouched, never mapped, never echoed)', async () => {
    const odd = [dbError('AJ_SOMETHING_NEW: unmapped'), dbError('connection terminated'), dbError('deadlock detected', '40P01'), dbError('aj_not_found lower case'), new Error('xAJ_NOT_FOUND in the middle')];
    for (const e of odd) {
      const got = await run(e).catch((x) => x);
      expect(got, e.message).toBe(e);
      expect(got).not.toBeInstanceOf(ApiError);
    }
  });

  it('a successful call returns its value', async () => {
    expect(await dbCall(async () => 42)).toBe(42);
  });
});
