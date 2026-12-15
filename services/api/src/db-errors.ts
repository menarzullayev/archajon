import { ApiError } from './errors.ts';

/** AJ0xx errors raised by the database functions (migrations 0011, 0013) -> HTTP. Messages carry the code word after "AJ_". */
export const DB_ERROR_MAP: Record<string, ApiError['status'] | undefined> = {
  AJ_NOT_FOUND: 404, AJ_TARGET_NOT_FOUND: 404, AJ_APPEAL_NOT_FOUND: 404,
  AJ_FORBIDDEN: 403, AJ_NOT_MODERATOR: 403, AJ_APPEAL_FORBIDDEN: 403, AJ_REMOVED_BY_MODERATION: 403,
  AJ_RESTORE_EXPIRED: 410, AJ_APPEAL_WINDOW_CLOSED: 410,
  AJ_RESTORE_CONFLICT: 409, AJ_REPORT_NOT_OPEN: 409, AJ_APPEAL_NOT_APPEALABLE: 409, AJ_APPEAL_EXISTS: 409, AJ_APPEAL_ALREADY_DECIDED: 409,
  AJ_BAD_KIND: 400, AJ_BAD_MODERATION_TARGET: 400,
  AJ_EXPORT_RATE_LIMIT: 429, AJ_BAD_TIMEZONE: 400, AJ_TIMEZONE_LIMIT: 429,
  AJ_BAD_JOB: 400, AJ_JOB_KEY_REUSED: 409,
  AJ_ALREADY_CLAIMED: 409, AJ_CLAIM_TOO_SOON: 429, AJ_TASK_NOT_TODAY: 404, AJ_TASK_INCOMPLETE: 409, AJ_TREE_REQUIRED: 409, AJ_FEATURE_OFF: 404,
};

/** Runs a database call and turns known domain errors into ApiError; anything else is rethrown untouched (and becomes a plain 500). */
export async function dbCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const code = (e as { code?: string }).code;
    const word = /^AJ_[A-Z_]+/.exec((e as Error).message ?? '')?.[0];
    if (word && DB_ERROR_MAP[word]) throw new ApiError(DB_ERROR_MAP[word]!, word.slice(3));
    if (code === '22P02') throw new ApiError(400, 'INVALID_ID');                // malformed uuid / bigint text
    if (code === '23505') throw new ApiError(409, 'ALREADY_EXISTS');
    throw e;
  }
}
