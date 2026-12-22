import { openInvoice, openTelegramLink, shareMessage, shareStory, shareURL } from '@telegram-apps/sdk';
import { BOT_USERNAME, STORY_MEDIA_URL } from '../config.ts';

/** Same shape as packages/shared links.tree. Null when the bot username is not configured at build time. */
export const treeLink = (id: string, bot: string = BOT_USERNAME): string | null => (bot ? `https://t.me/${bot}?startapp=tree_${id}` : null);

export type ShareResult = 'shared' | 'unavailable';
export function shareToChat(link: string, text: string): ShareResult {
  try { if (shareURL.isAvailable()) { shareURL(link, text); return 'shared'; } } catch { /* fall through to the copy fallback */ }
  return 'unavailable';
}
/** "Post to my channel": Telegram's own share picker (t.me/share/url) lists the channels and groups the user may post to. It cannot target one channel by itself. */
export function shareToChannel(link: string, text: string): ShareResult {
  const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  try { if (openTelegramLink.isAvailable()) { openTelegramLink(url); return 'shared'; } } catch { /* fall through to a plain tab */ }
  try { return window.open(url, '_blank', 'noopener') ? 'shared' : 'unavailable'; } catch { return 'unavailable'; }
}
/** idea 15: the greeting entry (Mini App startapp=letters, the greeting writer). Pure, so it can be tested. */
export const greetingLink = (bot: string = BOT_USERNAME): string | null => (bot ? `https://t.me/${bot}?startapp=letters` : null);
/** Opens the greeting flow; 'unavailable' when there is no bot username or no way to open a link. */
export function shareToGreeting(): ShareResult {
  const url = greetingLink();
  if (!url) return 'unavailable';
  try { if (openTelegramLink.isAvailable()) { openTelegramLink(url); return 'shared'; } } catch { /* fall through to a plain tab */ }
  try { return window.open(url, '_blank', 'noopener') ? 'shared' : 'unavailable'; } catch { return 'unavailable'; }
}
/** idea 23: the card / video flow in the bot (its existing start link). Pure, so it can be tested. */
export const cardLink = (bot: string = BOT_USERNAME): string | null => (bot ? `https://t.me/${bot}?start=card` : null);
/** Opens the bot's card / video flow; 'unavailable' when there is no bot name or no way to open a link. */
export function shareToVideo(): ShareResult {
  const url = cardLink();
  if (!url) return 'unavailable';
  try { if (openTelegramLink.isAvailable()) { openTelegramLink(url); return 'shared'; } } catch { /* fall through to a plain tab */ }
  try { return window.open(url, '_blank', 'noopener') ? 'shared' : 'unavailable'; } catch { return 'unavailable'; }
}
/** Story needs a media file we host; without VITE_STORY_MEDIA_URL (or an old client) the button is hidden. */
/** idea 12: Telegram's own share of a message the bot prepared. false = not available; a refusal after that is not shown. */
export function sharePrepared(id: string): boolean {
  try { if (!shareMessage.isAvailable()) return false; void shareMessage(id).catch(() => undefined); return true; } catch { return false; }
}

export const canShareStory = (): boolean => { try { return !!STORY_MEDIA_URL && shareStory.isAvailable(); } catch { return false; } };
export function shareToStory(link: string, text: string): ShareResult {
  try { if (canShareStory()) { shareStory(STORY_MEDIA_URL, { text, widgetLink: { url: link } }); return 'shared'; } } catch { /* ignore */ }
  return 'unavailable';
}
export type SaveResult = 'shared' | 'downloaded' | 'preview';
/**
 * Hands a PNG to the user. Order: the system share sheet with the file (mobile browsers/WebViews that support it), then a download link.
 * Telegram.WebApp.downloadFile is not used: it needs an https URL of a file on a server, and this picture exists only on the device.
 * 'preview' = neither worked here; the caller shows the picture so it can be saved with a long press.
 */
export async function saveImage(blob: Blob, name: string): Promise<SaveResult> {
  const file = new File([blob], name, { type: 'image/png' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return 'shared'; }
  } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return 'shared'; /* the user closed the sheet */ }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'downloaded';
  } catch { return 'preview'; }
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
