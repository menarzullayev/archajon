// Language metadata and plurals shared by the synchronous and lazy i18n entry points; no non-Uzbek dictionary is imported here.
import type { UiKey } from './uz.js';

export type { UiKey };
export const LANGS = ['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { uz: "O'zbekcha", ru: 'Русский', en: 'English', kk: 'Қазақша', tg: 'Тоҷикӣ', tr: 'Türkçe', ar: 'العربية' };

/** ARCHA.59: the flag shown before each language (Unicode; the bot swaps in the animated archajon_emoji flag when custom emoji are on). */
export const LANG_FLAGS: Record<Lang, string> = { uz: '🇺🇿', ru: '🇷🇺', en: '🇬🇧', kk: '🇰🇿', tg: '🇹🇯', tr: '🇹🇷', ar: '🇸🇦' };

export function pickLang(code: string | undefined | null): Lang {
  const base = code?.toLowerCase().split('-')[0];
  return (LANGS as readonly string[]).includes(base ?? '') ? (base as Lang) : 'uz';
}

/** Languages written right to left. */
export const RTL_LANGS: readonly Lang[] = ['ar'];
export const isRtl = (lang: Lang): boolean => RTL_LANGS.includes(lang);
export const dirOf = (lang: Lang): 'rtl' | 'ltr' => (isRtl(lang) ? 'rtl' : 'ltr');

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
/**
 * Texts with a count whose noun changes with the number. Arabic needs all six categories, English two and Russian three (one, few, many); Turkish, uz, kk, tg use one form after a number;
 * Russian label-style texts such as "Шаров: {n}" need no form). `other` is the dictionary text itself, so a missing category falls back to it.
 */
export const PLURALS: Partial<Record<Lang, Partial<Record<UiKey, Partial<Record<PluralCategory, string>>>>>> = {
  ar: {
    cdDay: { zero: 'لا أيام', one: 'يوم واحد', two: 'يومان', few: '{n} أيام', many: '{n} يومًا', other: '{n} يوم' },
    cdHour: { zero: 'لا ساعات', one: 'ساعة واحدة', two: 'ساعتان', few: '{n} ساعات', many: '{n} ساعة', other: '{n} ساعة' },
    cdMin: { zero: 'لا دقائق', one: 'دقيقة واحدة', two: 'دقيقتان', few: '{n} دقائق', many: '{n} دقيقة', other: '{n} دقيقة' },
    cdSec: { zero: 'لا ثوان', one: 'ثانية واحدة', two: 'ثانيتان', few: '{n} ثوان', many: '{n} ثانية', other: '{n} ثانية' },
    uiPlacesCount: { zero: 'لا أصدقاء من {cap}', one: 'صديق واحد من {cap}', two: 'صديقان من {cap}', few: '{n} أصدقاء من {cap}', many: '{n} صديقًا من {cap}', other: '{n} صديق من {cap}' },
    uiBaubles: { zero: 'لا كرات زينة', one: 'كرة زينة واحدة', two: 'كرتا زينة', few: '{n} كرات زينة', many: '{n} كرة زينة', other: '{n} كرة زينة' },
    uiBalance: { zero: 'لا نقاط', one: 'نقطة واحدة', two: 'نقطتان', few: '{n} نقاط', many: '{n} نقطة', other: '{n} نقطة' },
    uiPackPoints: { zero: 'لا نقاط', one: 'نقطة واحدة', two: 'نقطتان', few: '{n} نقاط', many: '{n} نقطة', other: '{n} نقطة' },
    uiAiCost: { zero: 'مجانًا', one: 'نقطة واحدة', two: 'نقطتان', few: '{n} نقاط', many: '{n} نقطة', other: '{n} نقطة' },
    uiLetterUnlock: { zero: 'افتح مجانًا', one: 'افتح بنقطة واحدة', two: 'افتح بنقطتين', few: 'افتح بـ {n} نقاط', many: 'افتح بـ {n} نقطة', other: 'افتح بـ {n} نقطة' },
    uiSendLimit: { zero: 'لا نقاط في اليوم', one: 'حتى نقطة واحدة في اليوم', two: 'حتى نقطتين في اليوم', few: 'حتى {n} نقاط في اليوم', many: 'حتى {n} نقطة في اليوم', other: 'حتى {n} نقطة في اليوم' },
    uiAchProgress: { zero: 'وصلت إلى مرحلة {level}', one: 'مرحلة {level}: بقي صديق واحد', two: 'مرحلة {level}: بقي صديقان', few: 'مرحلة {level}: بقي {n} أصدقاء', many: 'مرحلة {level}: بقي {n} صديقًا', other: 'مرحلة {level}: بقي {n} صديق' },
    uiFeedMilestone: { zero: '✨ {who}: لا أصدقاء', one: '✨ {who}: صديق واحد', two: '✨ {who}: صديقان', few: '✨ {who}: {n} أصدقاء', many: '✨ {who}: {n} صديقًا', other: '✨ {who}: {n} صديقًا' },
    uiFeedMilestoneFrom: { zero: '✨ {who}: لا أصدقاء · {region}', one: '✨ {who}: صديق واحد · {region}', two: '✨ {who}: صديقان · {region}', few: '✨ {who}: {n} أصدقاء · {region}', many: '✨ {who}: {n} صديقًا · {region}', other: '✨ {who}: {n} صديقًا · {region}' },
  },
  en: {
    uiBaubles: { one: '{n} bauble' },
    uiGuessCount: { one: '{n} guess' },
    uiBalance: { one: '{n} point' },
    uiPackPoints: { one: '{n} point' },
    uiAiCost: { one: '{n} point' },
    uiAchCelebrateBody: { one: '{n} friend added a bauble to your tree.' },
    uiAchProgress: { one: '{level} stage: {n} more friend' },
    uiLetterUnlock: { one: 'Open for {n} point' },
    uiSendLimit: { one: 'Up to {n} point a day' },
    uiDaysLeft: { one: '{n} day left' },
    uiGiftsN: { one: '{n} gift' },
    uiDeleteTreeWarn: { one: "Warning: {n} bauble and all wishes will be lost, and your friends' link will stop working." },
    uiDailyGot: { one: '+{n} point! Days in a row: {streak}' },
    uiTaskGot: { one: '+{n} point' },
    uiHomeFriendsN: { one: '{n} friend' },
    ltStateOpened: { one: '{n} letter in the box, {o} opened.' },
    uiFeedMilestone: { one: '✨ {who}: {n} friend' },
    uiFeedMilestoneFrom: { one: '✨ {who}: {n} friend · {region}' },
  },
  ru: {
    // the friends counter (owner decision 104): "1 друг из 15", "2 друга из 15", "5 друзей из 15"
    uiPlacesCount: { one: '{n} друг из {cap}', few: '{n} друга из {cap}', many: '{n} друзей из {cap}', other: '{n} друзей из {cap}' },
    uiGuessCount: { one: '{n} догадка', few: '{n} догадки' },
    uiBalance: { one: '{n} балл', few: '{n} балла' },
    uiPackPoints: { one: '{n} балл', few: '{n} балла' },
    uiAiCost: { one: '{n} балл', few: '{n} балла' },
    uiSendLimit: { one: 'До {n} балла в сутки' },
    uiDeleteTreeWarn: { one: 'Внимание: {n} шар и все пожелания будут потеряны, ссылка у друзей перестанет работать.', few: 'Внимание: {n} шара и все пожелания будут потеряны, ссылка у друзей перестанет работать.' },
    uiFeedMilestone: { one: '✨ {who}: {n} друг', few: '✨ {who}: {n} друга' },
    uiFeedMilestoneFrom: { one: '✨ {who}: {n} друг · {region}', few: '✨ {who}: {n} друга · {region}' },
  },
};
