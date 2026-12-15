import { openInvoice, shareStory, shareURL } from '@telegram-apps/sdk';
import { BOT_USERNAME, STORY_MEDIA_URL } from '../config.ts';

/** Same shape as packages/shared links.tree. Null when the bot username is not configured at build time. */
export const treeLink = (id: string, bot: string = BOT_USERNAME): string | null => (bot ? `https://t.me/${bot}?startapp=tree_${id}` : null);

export type ShareResult = 'shared' | 'unavailable';
export function shareToChat(link: string, text: string): ShareResult {
  try { if (shareURL.isAvailable()) { shareURL(link, text); return 'shared'; } } catch { /* fall through to the copy fallback */ }
  return 'unavailable';
}
/** Story needs a media file we host; without VITE_STORY_MEDIA_URL (or an old client) the button is hidden. */
export const canShareStory = (): boolean => { try { return !!STORY_MEDIA_URL && shareStory.isAvailable(); } catch { return false; } };
export function shareToStory(link: string, text: string): ShareResult {
  try { if (canShareStory()) { shareStory(STORY_MEDIA_URL, { text, widgetLink: { url: link } }); return 'shared'; } } catch { /* ignore */ }
  return 'unavailable';
}
export async function copyText(s: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(s); return true; } catch { return false; }
}

export type PayResult = 'paid' | 'cancelled' | 'failed' | 'pending';
/** Opens a Stars invoice link from the API inside Telegram. Anything unexpected counts as failed. */
export async function payInvoice(link: string): Promise<PayResult> {
  try {
    if (!openInvoice.isAvailable()) return 'failed';
    const s = await openInvoice(link, 'url');
    return s === 'paid' || s === 'cancelled' || s === 'pending' ? s : 'failed';
  } catch { return 'failed'; }
}
