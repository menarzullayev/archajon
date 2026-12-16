// The ONE source of user-facing text (uz default, ru, en, kk, tg, tr, ar). The bot imports it today, the Mini App later.
import { uz, type Key } from './uz.js';
import { ru } from './ru.js';
import { en } from './en.js';
import { kk } from './kk.js';
import { tg } from './tg.js';
import { tr } from './tr.js';
import { ar } from './ar.js';

export type { Key };
export const LANGS = ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { uz: "O'zbekcha", ru: 'Русский', en: 'English', kk: 'Қазақша', tg: 'Тоҷикӣ', tr: 'Türkçe', ar: 'العربية' };

/** ARCHA.59: the flag shown before each language (Unicode; the bot swaps in the animated archajon_emoji flag when custom emoji are on). */
export const LANG_FLAGS: Record<Lang, string> = { uz: '🇺🇿', ru: '🇷🇺', en: '🇬🇧', kk: '🇰🇿', tg: '🇹🇯', tr: '🇹🇷', ar: '🇸🇦' };

export function pickLang(code: string | undefined | null): Lang {
  const base = code?.toLowerCase().split('-')[0];
  return (LANGS as readonly string[]).includes(base ?? '') ? (base as Lang) : 'uz';
}

export const DICTS: Record<Lang, Record<Key, string>> = { uz, ru, en, kk, tg, tr, ar };
export const t = (lang: Lang, key: Key): string => DICTS[lang][key];

/** Languages written right to left. */
export const RTL_LANGS: readonly Lang[] = ['ar'];
export const isRtl = (lang: Lang): boolean => RTL_LANGS.includes(lang);
export const dirOf = (lang: Lang): 'rtl' | 'ltr' => (isRtl(lang) ? 'rtl' : 'ltr');

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
/**
 * Texts with a count whose noun changes with the number. Only Arabic needs it (six categories; Turkish, uz, kk, tg use one form after a number;
 * ru/en keep the sentence shapes that do not need it). `other` is the dictionary text itself, so a missing category falls back to it.
 */
export const PLURALS: Partial<Record<Lang, Partial<Record<Key, Partial<Record<PluralCategory, string>>>>>> = {
  ar: {
    uiBaubles: { zero: 'لا كرات زينة', one: 'كرة زينة واحدة', two: 'كرتا زينة', few: '{n} كرات زينة', many: '{n} كرة زينة', other: '{n} كرة زينة' },
    uiBalance: { zero: 'لا نقاط', one: 'نقطة واحدة', two: 'نقطتان', few: '{n} نقاط', many: '{n} نقطة', other: '{n} نقطة' },
    uiPackPoints: { zero: 'لا نقاط', one: 'نقطة واحدة', two: 'نقطتان', few: '{n} نقاط', many: '{n} نقطة', other: '{n} نقطة' },
    uiAiCost: { zero: 'مجانًا', one: 'نقطة واحدة', two: 'نقطتان', few: '{n} نقاط', many: '{n} نقطة', other: '{n} نقطة' },
    uiLetterUnlock: { zero: 'افتح مجانًا', one: 'افتح بنقطة واحدة', two: 'افتح بنقطتين', few: 'افتح بـ {n} نقاط', many: 'افتح بـ {n} نقطة', other: 'افتح بـ {n} نقطة' },
    uiSendLimit: { zero: 'لا نقاط في اليوم', one: 'حتى نقطة واحدة في اليوم', two: 'حتى نقطتين في اليوم', few: 'حتى {n} نقاط في اليوم', many: 'حتى {n} نقطة في اليوم', other: 'حتى {n} نقطة في اليوم' },
    uiAchProgress: { zero: 'وصلت إلى {level}', one: 'بقيت كرة زينة واحدة للوصول إلى {level}', two: 'بقيت كرتا زينة للوصول إلى {level}', few: 'بقيت {n} كرات زينة للوصول إلى {level}', many: 'بقيت {n} كرة زينة للوصول إلى {level}', other: 'بقيت {n} كرة زينة للوصول إلى {level}' },
  },
};

/** The text for `key` in `lang` for the count `n`: the plural form when the language has one, else the dictionary text. */
export function tn(lang: Lang, key: Key, n: number): string {
  const forms = PLURALS[lang]?.[key];
  if (!forms) return DICTS[lang][key];
  return forms[new Intl.PluralRules(lang).select(n) as PluralCategory] ?? DICTS[lang][key];
}
