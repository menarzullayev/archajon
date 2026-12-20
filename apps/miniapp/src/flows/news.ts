import { openTelegramLink } from '@telegram-apps/sdk';

/** The Archajon news channel (decision 88): the About page's row opens it in Telegram. */
export const NEWS_CHANNEL_URL = 'https://t.me/archajon_news';

/** Opens the news channel with Telegram's openTelegramLink; a plain browser opens a new tab. */
export function openNewsChannel(): void {
  try { if (openTelegramLink.isAvailable()) { openTelegramLink(NEWS_CHANNEL_URL); return; } } catch { /* fall through */ }
  window.open(NEWS_CHANNEL_URL, '_blank', 'noopener');
}
