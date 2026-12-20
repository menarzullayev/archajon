// Decision 105: the notifications list as pure data, so the bell's read state is the same before the server answers and after.
import type { Key } from '@archajon/shared/i18n/lazy';

export type InboxT = (k: Key, v?: Record<string, string | number>) => string;
export interface InboxLike { items: { id: string; read: boolean; actionStatus: string }[]; unread: number }

/** One item marked read (tapped). Unknown or already-read items change nothing, so the count never goes below the truth. */
export function markItemRead<D extends InboxLike>(d: D, id: string): D {
  const it = d.items.find((i) => i.id === id);
  if (!it || it.read) return d;
  return { ...d, unread: Math.max(0, d.unread - 1), items: d.items.map((i) => (i.id === id ? { ...i, read: true } : i)) };
}

/** "Hammasini o'qilgan deb belgilash": every item read; rewards stay pending until claimed. */
export function markAllRead<D extends InboxLike>(d: D): D {
  return { ...d, unread: 0, items: d.items.map((i) => ({ ...i, read: true })) };
}

/** Relative time in the app's language: "Hozir", "40 daqiqa oldin", "Kecha", "2 kun oldin". Future or skewed clocks read as "now". */
export function timeAgo(iso: string, now: number, t: InboxT): string {
  const s = (now - new Date(iso).getTime()) / 1000;
  if (s < 60) return t('uiTimeNow');
  const m = Math.floor(s / 60);
  if (m < 60) return t('uiTimeMinAgo', { n: m });
  const h = Math.floor(s / 3600);
  if (h < 24) return t('uiTimeHourAgo', { n: h });
  const days = Math.floor(s / 86400);
  return days === 1 ? t('uiTimeYesterday') : t('uiTimeDaysAgo', { n: days });
}
