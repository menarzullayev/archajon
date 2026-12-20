// decision 90: dates in the app language with the 24-hour clock and the day first: 20.12.2026, 15:33. The device time zone.
import type { Lang } from './translate.ts';

const LOCALE: Record<Lang, string> = { uz: 'uz', ru: 'ru', en: 'en-GB', kk: 'kk', tg: 'tg', tr: 'tr', ar: 'ar' };

function format(iso: string | Date, lang: Lang, withTime: boolean): string {
  const parts = new Intl.DateTimeFormat(LOCALE[lang], {
    day: '2-digit', month: '2-digit', year: 'numeric', numberingSystem: 'latn',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const } : {}),
  }).formatToParts(typeof iso === 'string' ? new Date(iso) : iso);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const date = [get('day'), get('month'), get('year')].join('.');
  return withTime ? `${date}, ${get('hour')}:${get('minute')}` : date;
}

/** 20.12.2026 */
export const formatDate = (iso: string | Date, lang: Lang): string => format(iso, lang, false);
/** 20.12.2026, 15:33 */
export const formatDateTime = (iso: string | Date, lang: Lang): string => format(iso, lang, true);
