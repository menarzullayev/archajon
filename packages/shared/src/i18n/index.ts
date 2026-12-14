// The ONE source of user-facing text (uz default, ru, en; kk/tg are partial overlays on uz). The bot imports it today, the Mini App later.
import { uz, type Key } from './uz.js';
import { ru } from './ru.js';
import { en } from './en.js';
import { kk } from './kk.js';
import { tg } from './tg.js';

export type { Key };
export const LANGS = ['uz', 'ru', 'en', 'kk', 'tg'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { uz: "O'zbekcha", ru: 'Русский', en: 'English', kk: 'Қазақша', tg: 'Тоҷикӣ' };

export function pickLang(code: string | undefined | null): Lang {
  const base = code?.toLowerCase().split('-')[0];
  return (LANGS as readonly string[]).includes(base ?? '') ? (base as Lang) : 'uz';
}

export const DICTS: Record<Lang, Record<Key, string>> = { uz, ru, en, kk, tg };
export const t = (lang: Lang, key: Key): string => DICTS[lang][key];
