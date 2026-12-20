// Load test on prod (owner, 2026-12-21): synthetic people get Telegram ids from this value up. Real Telegram user ids are far below it,
// so nothing addressed to such an id may ever reach the Telegram Bot API (it would be refused and could get the bot token limited).
export const LOAD_TEST_MIN_USER_ID = 9_000_000_000_000;

/** True for a synthetic load-test person: a number or a string of digits at or above LOAD_TEST_MIN_USER_ID. */
export function isLoadTestUser(id: unknown): boolean {
  if (typeof id === 'number') return Number.isFinite(id) && id >= LOAD_TEST_MIN_USER_ID;
  if (typeof id === 'string' && /^\d{1,20}$/.test(id)) return Number(id) >= LOAD_TEST_MIN_USER_ID;
  return false;
}

/** Synthetic group/channel chats get ids at or below this value; real Telegram chat ids (-100xxxxxxxxxx) are far above it. */
export const LOAD_TEST_MAX_CHAT_ID = -9_000_000_000_000;

/** True for a synthetic group chat: a number or a string of digits at or below LOAD_TEST_MAX_CHAT_ID. */
export function isLoadTestChat(id: unknown): boolean {
  if (typeof id === 'number') return Number.isFinite(id) && id <= LOAD_TEST_MAX_CHAT_ID;
  if (typeof id === 'string' && /^-\d{1,20}$/.test(id)) return Number(id) <= LOAD_TEST_MAX_CHAT_ID;
  return false;
}

/** A synthetic person or a synthetic group chat: nothing addressed to it may reach Telegram. */
export const isLoadTestId = (id: unknown): boolean => isLoadTestUser(id) || isLoadTestChat(id);

/** Synthetic Stars payments of the seeded load-test people carry this charge-id prefix; they never exist on Telegram (owner, 2026-12-21). */
export const SEED_CHARGE_PREFIX = 'seed_';
