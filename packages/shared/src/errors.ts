import type { Key } from './i18n/index.js';

/**
 * Every error code that crosses a service boundary, in one list: the `error` string of services/ledger, the `code` of
 * services/api (ApiError), the database words (AJ_<CODE> -> <CODE>) and what the bot shows. `status` is the HTTP status
 * the code is returned with (null = never an HTTP answer); `i18n` names the user-facing text in packages/shared/src/i18n.
 * packages/shared/test/errors.test.ts greps the services and fails when a code is returned that is not listed here.
 */
export interface ErrorInfo { readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429 | 500 | 502 | 503 | null; readonly i18n: Key; readonly from: readonly ('ledger' | 'api' | 'db' | 'bot')[] }
const e = (status: ErrorInfo['status'], i18n: Key, ...from: ErrorInfo['from'][number][]): ErrorInfo => ({ status, i18n, from });

export const ERRORS = {
  // shared by several services
  UNAUTHORIZED: e(401, 'errUnauthorized', 'ledger', 'api'),
  INSUFFICIENT_POINTS: e(409, 'errInsufficientPoints', 'ledger', 'api'),
  TRANSFER_SELF: e(422, 'errTransferSelf', 'ledger', 'api'),
  GIFT_TO_SELF: e(422, 'errGiftTarget', 'ledger', 'api'),
  NOT_FOUND: e(404, 'errNotFound', 'api', 'db'),
  FORBIDDEN: e(403, 'errForbidden', 'api', 'db'),
  PROMO_INVALID: e(404, 'errPromoInvalid', 'ledger', 'api'),
  PROMO_EXHAUSTED: e(409, 'errPromoUnavailable', 'ledger', 'api'),
  PROMO_REGION: e(403, 'errPromoUnavailable', 'ledger', 'api'),
  EARN_LIMIT: e(429, 'errDailyLimit', 'ledger', 'api'),
  TRANSFER_DAILY_LIMIT: e(429, 'errDailyLimit', 'ledger', 'api'),
  // ledger
  INTERNAL: e(500, 'errInternal', 'ledger'),
  BAD_REQUEST: e(400, 'errInvalid', 'ledger'),
  ZERO_DELTA: e(422, 'errInvalid', 'ledger'),
  RESERVED_REASON: e(422, 'errInvalid', 'ledger'),
  CREDIT_ONLY_REASON: e(422, 'errInvalid', 'ledger'),
  INVALID_PAYMENT: e(422, 'errInvalid', 'ledger'),
  FLAG_NOT_OPEN: e(404, 'errNotFound', 'ledger'),
  PAYMENT_NOT_FOUND: e(404, 'errNotFound', 'ledger', 'api'),
  REQUEST_NOT_FOUND: e(404, 'errNotFound', 'ledger', 'api'),
  SPEND_NOT_FOUND: e(404, 'errNotFound', 'ledger'),
  NO_ACTIVE_SUBSCRIPTION: e(404, 'errNotFound', 'ledger', 'api'),
  UNKNOWN_ITEM: e(404, 'errUnknownItem', 'ledger', 'api'),
  GIFT_TARGET_REQUIRED: e(422, 'errGiftTarget', 'ledger'),
  REF_REQUIRED: e(422, 'errInvalid', 'ledger'),
  KEY_REUSED: e(409, 'errConflict', 'ledger'),
  ALREADY_OWNED: e(409, 'errAlreadyDone', 'ledger', 'api'),
  NOT_REFUNDABLE: e(409, 'errRefundDenied', 'ledger', 'api'),
  REFUND_WINDOW_CLOSED: e(409, 'errRefundDenied', 'ledger', 'api'),
  POINTS_USED: e(409, 'errRefundDenied', 'ledger', 'api'),
  ALREADY_REQUESTED: e(409, 'errAlreadyDone', 'ledger', 'api'),
  NOT_PENDING: e(409, 'errConflict', 'ledger'),
  TOO_MANY_OPEN_INVOICES: e(429, 'errRateLimited', 'ledger', 'api'),
  TELEGRAM_REFUND_FAILED: e(502, 'errPaymentUnavailable', 'ledger'),
  TELEGRAM_SUBSCRIPTION_FAILED: e(502, 'errPaymentUnavailable', 'ledger'),
  TELEGRAM_INVOICE_FAILED: e(502, 'errPaymentUnavailable', 'ledger'),
  // api
  BANNED: e(403, 'errBanned', 'api'),
  RATE_LIMITED: e(429, 'errRateLimited', 'api'),
  // ARCHA.30 admin tools
  UNKNOWN_ACTION: e(404, 'errNotFound', 'api'),
  REASON_REQUIRED: e(400, 'errInvalid', 'api'),
  CONFIRM_INVALID: e(409, 'errExpired', 'api'),
  LIMIT_REACHED: e(429, 'errDailyLimit', 'api'),
  TARGET_IS_STAFF: e(409, 'errConflict', 'api'),
  NOT_REPORTED: e(403, 'errForbidden', 'api'),
  LAST_OWNER: e(409, 'errConflict', 'api'),
  PRICES_VERSION_MISMATCH: e(409, 'errConflict', 'api', 'ledger'),
  PROMO_EXISTS: e(409, 'errAlreadyDone', 'ledger', 'api'),
  INIT_DATA_EXPIRED: e(401, 'errUnauthorized', 'api'),
  INVALID_INIT_DATA: e(401, 'errUnauthorized', 'api'),
  INVALID_ID: e(400, 'errInvalid', 'api', 'db'),
  INVALID_JSON: e(400, 'errInvalid', 'api'),
  INVALID_BODY: e(400, 'errInvalid', 'api'),
  INVALID_QUERY: e(400, 'errInvalid', 'api'),
  UNKNOWN_QUESTION: e(400, 'errInvalid', 'api'),
  ALREADY_EXISTS: e(409, 'errAlreadyDone', 'api', 'db'),
  TREE_EXISTS: e(409, 'errAlreadyDone', 'api'),
  ALREADY_GUESSED: e(409, 'errAlreadyDone', 'api'),
  NOT_READY: e(409, 'errNotReady', 'api'),
  REGION_REQUIRED: e(409, 'errRegionRequired', 'api'),
  EXPORT_EXPIRED: e(410, 'errExpired', 'api'),
  NOT_CONFIGURED: e(503, 'errNotReady', 'api'),
  PAYMENT_UNAVAILABLE: e(502, 'errPaymentUnavailable', 'api'),
  OWN_TREE: e(403, 'errOwnTree', 'api'),
  NOT_OWNER: e(403, 'errNotOwner', 'api'),
  FEATURE_OFF: e(404, 'errFeatureOff', 'api'),
  NOT_MEMBER: e(403, 'errNotMember', 'api'),
  // ARCHA.32 consent + age gate, ARCHA.28 jobs
  AGE_RESTRICTED: e(403, 'errForbidden', 'api'),
  AGE_ALREADY_SET: e(409, 'errAlreadyDone', 'api'),
  CONSENT_VERSION_STALE: e(409, 'errConflict', 'api'),
  JOB_KEY_REUSED: e(409, 'errConflict', 'api', 'db'),
  // ARCHA.35 tree privacy and web login
  TREE_CLOSED: e(403, 'errTreeClosed', 'api'),
  OIDC_UNAVAILABLE: e(502, 'errOidcUnavailable', 'api'),
  // database words (AJ_<CODE>), see DB_ERROR_MAP in services/api/src/db-errors.ts
  TARGET_NOT_FOUND: e(404, 'errNotFound', 'db'),
  APPEAL_NOT_FOUND: e(404, 'errNotFound', 'db'),
  NOT_MODERATOR: e(403, 'errForbidden', 'db'),
  APPEAL_FORBIDDEN: e(403, 'errForbidden', 'db'),
  REMOVED_BY_MODERATION: e(403, 'errForbidden', 'db'),
  RESTORE_EXPIRED: e(410, 'errExpired', 'db'),
  APPEAL_WINDOW_CLOSED: e(410, 'errExpired', 'db'),
  RESTORE_CONFLICT: e(409, 'errConflict', 'db'),
  REPORT_NOT_OPEN: e(409, 'errConflict', 'db'),
  APPEAL_NOT_APPEALABLE: e(409, 'errConflict', 'db'),
  APPEAL_EXISTS: e(409, 'errAlreadyDone', 'db'),
  APPEAL_ALREADY_DECIDED: e(409, 'errAlreadyDone', 'db'),
  BAD_KIND: e(400, 'errInvalid', 'db'),
  BAD_MODERATION_TARGET: e(400, 'errInvalid', 'db'),
  EXPORT_RATE_LIMIT: e(429, 'errRateLimited', 'db'),
  BAD_JOB: e(400, 'errInvalid', 'db'),
  // bot: never an HTTP answer, only text the bot sends (keys exist in the i18n source)
  BOT_PRECHECKOUT_FAILED: e(null, 'preCheckoutError', 'bot'),
  BOT_TEMPORARY: e(null, 'tempError', 'bot'),
  BOT_PAYMENT_DELAYED: e(null, 'payDelayed', 'bot'),
  BOT_SUPPORT_LIMIT: e(null, 'supportLimit', 'bot'),
} as const satisfies Record<string, ErrorInfo>;
export type ErrorCode = keyof typeof ERRORS;
