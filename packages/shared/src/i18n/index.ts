// The ONE source of user-facing text (uz default, ru, en, kk, tg, tr, ar). The bot and the API import it synchronously; the apps use '@archajon/shared/i18n/lazy'.
import { uz, type Key } from './uz.js';
import { ru } from './ru.js';
import { en } from './en.js';
import { kk } from './kk.js';
import { tg } from './tg.js';
import { tr } from './tr.js';
import { ar } from './ar.js';
import { PLURALS, type Lang, type PluralCategory } from './core.js';

export * from './core.js';
export const DICTS: Record<Lang, Record<Key, string>> = { uz, ru, en, kk, tg, tr, ar };
export const t = (lang: Lang, key: Key): string => DICTS[lang][key];

/** The text for `key` in `lang` for the count `n`: the plural form when the language has one, else the dictionary text. */
export function tn(lang: Lang, key: Key, n: number): string {
  const forms = PLURALS[lang]?.[key];
  if (!forms) return DICTS[lang][key];
  return forms[new Intl.PluralRules(lang).select(n) as PluralCategory] ?? DICTS[lang][key];
}
