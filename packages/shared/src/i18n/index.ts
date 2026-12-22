// The ONE source of user-facing text (uz default, ru, en, kk, tg, tr, ar). The bot and the API import it synchronously; the apps use '@archajon/shared/i18n/lazy'.
// Each language is two dictionaries: the UI texts (uz.ts, ru.ts, ...) and the bot-only texts (bot-uz.ts, ...). Only this entry merges them,
// so the Mini App bundle (lazy.ts) never carries the bot texts.
import { uz, type UiKey } from './uz.js';
import { ru } from './ru.js';
import { en } from './en.js';
import { kk } from './kk.js';
import { tg } from './tg.js';
import { tr } from './tr.js';
import { ar } from './ar.js';
import { botUz, botPluralsUz, type BotKey } from './bot-uz.js';
import { botRu, botPluralsRu } from './bot-ru.js';
import { botEn, botPluralsEn } from './bot-en.js';
import { botKk, botPluralsKk } from './bot-kk.js';
import { botTg, botPluralsTg } from './bot-tg.js';
import { botTr, botPluralsTr } from './bot-tr.js';
import { botAr, botPluralsAr } from './bot-ar.js';

import { PLURALS as UI_PLURALS, type Lang, type PluralCategory } from './core.js';

export * from './core.js';
export type Key = UiKey | BotKey;

export const DICTS: Record<Lang, Record<Key, string>> = {
  uz: { ...uz, ...botUz },
  ru: { ...ru, ...botRu },
  en: { ...en, ...botEn },
  kk: { ...kk, ...botKk },
  tg: { ...tg, ...botTg },
  tr: { ...tr, ...botTr },
  ar: { ...ar, ...botAr },
};

type Forms = Partial<Record<PluralCategory, string>>;
const withBot = (ui: Partial<Record<UiKey, Forms>> | undefined, bot: Partial<Record<BotKey, Forms>>): Partial<Record<Key, Forms>> => ({ ...ui, ...bot });

/** Plural forms for the UI and the bot texts together. */
export const PLURALS: Partial<Record<Lang, Partial<Record<Key, Forms>>>> = {
  uz: withBot(UI_PLURALS.uz, botPluralsUz),
  ru: withBot(UI_PLURALS.ru, botPluralsRu),
  en: withBot(UI_PLURALS.en, botPluralsEn),
  kk: withBot(UI_PLURALS.kk, botPluralsKk),
  tg: withBot(UI_PLURALS.tg, botPluralsTg),
  tr: withBot(UI_PLURALS.tr, botPluralsTr),
  ar: withBot(UI_PLURALS.ar, botPluralsAr),
};

export const t = (lang: Lang, key: Key): string => DICTS[lang][key];

/** The text for `key` in `lang` for the count `n`: the plural form when the language has one, else the dictionary text. */
export function tn(lang: Lang, key: Key, n: number): string {
  const forms = PLURALS[lang]?.[key];
  if (!forms) return DICTS[lang][key];
  return forms[new Intl.PluralRules(lang).select(n) as PluralCategory] ?? DICTS[lang][key];
}
