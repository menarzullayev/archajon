/** What an alert needs: where to send it. Both missing = the alert cannot be delivered and says so. */
export interface AlertCtx { botToken?: string | undefined; ownerChatId?: number | undefined; fetch?: typeof fetch | undefined }

const THROTTLE_MS = 6 * 3600_000;
const sent = new Map<string, number>();

/**
 * Tells the owner something is wrong with the money (D5). The text must hold counts and check names only, never personal data.
 * The same alert key is sent at most once per 6 hours per process. If the owner address is not configured the schedule FAILS, so the
 * problem shows up in jobs.schedules.last_error instead of vanishing.
 */
export async function alertOwner(c: AlertCtx, key: string, text: string, now = Date.now()): Promise<boolean> {
  if (!c.botToken || !c.ownerChatId) throw new Error('OWNER_CHAT_ID / BOT_TOKEN not configured: the alert was NOT delivered: ' + text.slice(0, 120));
  const last = sent.get(key);
  if (last !== undefined && now - last < THROTTLE_MS) return false;
  const res = await (c.fetch ?? fetch)(`https://api.telegram.org/bot${c.botToken}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: c.ownerChatId, text: `⚠️ Archajon: ${text}`.slice(0, 1000), disable_notification: false }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => { throw new Error('telegram request failed'); });   // the URL holds the token: never put the original error in a message
  if (!res.ok) throw new Error(`owner alert failed (HTTP ${res.status})`);
  sent.set(key, now);
  return true;
}
export const resetAlertThrottle = () => sent.clear();
