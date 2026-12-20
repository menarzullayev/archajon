import { t, type Lang } from './i18n.js';
import type { Button } from './ports.js';

/** Decision 55c: every list in the chat shows 10 rows a page, with one navigation row "◀ Oldingi · 2/5 · Keyingi ▶". */
export const PAGE_ROWS = 10;
/** A page also stops early when its text would pass this many characters (Telegram's limit is 4096; 500-character letters must still fit). */
export const PAGE_CHARS = 3300;
/** The middle button of the navigation row: it only answers the callback (registered once in bot.ts). */
export const PAGER_NOOP = 'pg:noop';

export interface Paged<T> { items: T[]; page: number; pages: number }

/**
 * Cuts a list into pages: at most PAGE_ROWS items and PAGE_CHARS characters (`weight` = the characters one item adds) a page.
 * `pageNo` is zero-based and is clamped into range, so a stale "next" on a list that shrank still shows the last page.
 * The cut depends only on the list, so every call agrees on where a page starts.
 */
export function paginate<T>(all: T[], pageNo: number, weight: (x: T) => number = () => 0): Paged<T> {
  const pages: T[][] = [];
  let cur: T[] = []; let chars = 0;
  for (const x of all) {
    const w = weight(x);
    if (cur.length > 0 && (cur.length >= PAGE_ROWS || chars + w > PAGE_CHARS)) { pages.push(cur); cur = []; chars = 0; }
    cur.push(x); chars += w;
  }
  pages.push(cur);   // the last page (an empty list is one empty page)
  const page = Math.min(Math.max(0, Math.trunc(pageNo) || 0), pages.length - 1);
  return { items: pages[page]!, page, pages: pages.length };
}

/** "◀ Oldingi · 2/5 · Keyingi ▶": the arrows at the ends are left out, the middle button is not an action. `data(p)` = the callback of the zero-based page p. No row for a single page. */
export function pagerRow(l: Lang, page: number, pages: number, data: (page: number) => string): Button[] {
  if (pages <= 1) return [];
  return [
    ...(page > 0 ? [{ text: `◀ ${t(l, 'btnPgPrev')}`, callbackData: data(page - 1) }] : []),
    { text: `${page + 1}/${pages}`, callbackData: PAGER_NOOP },
    ...(page < pages - 1 ? [{ text: `${t(l, 'btnPgNext')} ▶`, callbackData: data(page + 1) }] : []),
  ];
}
