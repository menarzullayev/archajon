// Lazy shared dictionaries: uz is in the main bundle, the other six load as their own chunk only when chosen.
import { uz, type UiKey } from './uz.js';
import { PLURALS, type Lang, type PluralCategory } from './core.js';

export * from './core.js';

/** The Mini App's keys: the UI texts only (the bot texts are in bot-*.ts and never loaded here). */
export type Key = UiKey;

const loaded: Partial<Record<Lang, Record<UiKey, string>>> = { uz };
const loaders: Record<Exclude<Lang, 'uz'>, () => Promise<Record<UiKey, string>>> = {
  ru: () => import('./ru.js').then((m) => m.ru),
  en: () => import('./en.js').then((m) => m.en),
  kk: () => import('./kk.js').then((m) => m.kk),
  tg: () => import('./tg.js').then((m) => m.tg),
  tr: () => import('./tr.js').then((m) => m.tr),
  ar: () => import('./ar.js').then((m) => m.ar),
};
const pending: Partial<Record<Lang, Promise<void>>> = {};

export const isLoaded = (lang: Lang): boolean => loaded[lang] !== undefined;

/** Loads `lang` once; a failed import rejects and can be retried. */
export function loadLang(lang: Lang): Promise<void> {
  if (isLoaded(lang)) return Promise.resolve();
  const p = pending[lang] ??= loaders[lang as Exclude<Lang, 'uz'>]().then((dict) => { loaded[lang] = dict; });
  return p.catch((e: unknown) => { delete pending[lang]; throw e; });
}

export const dictOf = (lang: Lang): Record<UiKey, string> => loaded[lang] ?? uz;

/** Same as index.ts `tn`, reading through dictOf. */
export function tnLazy(lang: Lang, key: UiKey, n: number): string {
  const dict = dictOf(lang);
  const forms = PLURALS[lang]?.[key];
  if (!forms) return dict[key];
  return forms[new Intl.PluralRules(lang).select(n) as PluralCategory] ?? dict[key];
}
