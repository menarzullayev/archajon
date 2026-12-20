// decision 97: t.me links open inside Telegram (openTelegramLink). openLink is for web pages; in Web Telegram it did nothing visible.
import { openTelegramLink } from '@telegram-apps/sdk';

/** Opens a t.me link in Telegram; the browser tab only when Telegram is not there (a plain web visit). */
export function openTelegramUrl(url: string): void {
  try { if (openTelegramLink.isAvailable()) { openTelegramLink(url); return; } } catch { /* fall through */ }
  window.open(url, '_blank', 'noopener');
}
