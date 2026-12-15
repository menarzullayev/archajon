import { DICTS, pickLang, type Key, type Lang } from '@archajon/shared/i18n';

export { LANGS, LANG_NAMES, pickLang, type Key, type Lang } from '@archajon/shared/i18n';

/** `{name}` placeholders are replaced from `vars`; a missing var stays visible so the gap is noticed. */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  const text = DICTS[lang][key];
  return vars ? text.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m)) : text;
}

/** Stored choice first, then the Telegram user's language, then the browser's, then uz (the default). */
export function initialLang(stored: string | null, telegram: string | null, browser: string | null): Lang {
  return pickLang(stored ?? telegram ?? browser);
}
