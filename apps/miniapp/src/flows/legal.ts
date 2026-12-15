import { openLink } from '@telegram-apps/sdk';
import type { Lang } from '@archajon/shared';
import { API_BASE } from '../config.ts';

export type LegalKind = 'privacy' | 'terms';

/** The published text in the person's language, served by the API next to the Mini App (GET /privacy/<lang>, /terms/<lang>); absolute, because Telegram opens it outside the Mini App. */
export const legalUrl = (kind: LegalKind, lang: Lang): string => new URL(`/${kind}/${lang}`, API_BASE || window.location.origin).href;

/** Opens it with Telegram's openLink (the in-app browser); a plain browser falls back to a new tab. */
export function openLegal(kind: LegalKind, lang: Lang): void {
  const url = legalUrl(kind, lang);
  try { if (openLink.isAvailable()) { openLink(url); return; } } catch { /* fall through */ }
  window.open(url, '_blank', 'noopener,noreferrer');
}
