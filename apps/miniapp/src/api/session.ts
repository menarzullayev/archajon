// The session token lives in memory only: a reload re-runs the initData exchange, nothing secret touches storage.
// It expires after the server's `expiresIn` (15 minutes). An open app renews it itself: before a request when the token is about to
// expire, and after a 401 (owner decision 96: the Archa tab showed "Kirish uchun ilovani qayta och" after the token had run out).
let token: string | null = null;
let expiresAt = 0;
let renewer: (() => Promise<boolean>) | null = null;
let renewal: Promise<boolean> | null = null;
/** Renew this long before the server's expiry, so a request never leaves with a token that dies on the way. */
export const RENEW_MARGIN_MS = 60_000;

export const getToken = () => token;

/** A new token from the exchange; `expiresInSec` is the server's `expiresIn`. */
export const setToken = (t: string | null, expiresInSec = 900, now = Date.now()) => {
  token = t;
  expiresAt = t ? now + expiresInSec * 1000 : 0;
};

/** The token is valid for a while longer than the renew margin. */
export const tokenFresh = (now = Date.now()) => !!token && now < expiresAt - RENEW_MARGIN_MS;

/** The server refused the token: the next request renews first. */
export const markStale = () => { expiresAt = 0; };

/** How to get a new token (the same initData exchange as at start); registered by the boot provider. */
export function setRenewer(fn: (() => Promise<boolean>) | null) { renewer = fn; }

/** One renewal at a time: concurrent requests share it. False when there is no way to renew (outside Telegram, or the exchange refused). */
export function renewSession(): Promise<boolean> {
  if (!renewer) return Promise.resolve(false);
  renewal ??= renewer().catch(() => false).finally(() => { renewal = null; });
  return renewal;
}

const EAGER_COOLDOWN_MS = 30_000;
let lastEager = 0;
/** The server refused a session that was still fresh: renew now (at most once per 30 s), so the open screens load again by themselves. */
export function refusedSession(now = Date.now()): void {
  markStale();
  if (now - lastEager < EAGER_COOLDOWN_MS) return;
  lastEager = now;
  void renewSession();
}
