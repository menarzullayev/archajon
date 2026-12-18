import { DICTS, isRtl, pickLang, tn, type Key, type Lang } from '@archajon/shared/i18n';

export { LANGS, LANG_NAMES, RTL_LANGS, dirOf, isRtl, pickLang, type Key, type Lang } from '@archajon/shared/i18n';

/** `{name}` placeholders are replaced from `vars`; a missing var stays visible so the gap is noticed. */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  // a count picks the plural form of languages that have one (Arabic); the others return the dictionary text
  const text = typeof vars?.n === 'number' ? tn(lang, key, vars.n) : DICTS[lang][key];
  const filled = vars ? text.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? (isRtl(lang) ? isolate(vars[n]!) : String(vars[n])) : m)) : text;
  return isRtl(lang) ? filled.replace(BRAND, (b) => `${LRI}${b}${PDI}`) : filled;
}

// In right-to-left text numbers and brand names keep their own order: wrap them in bidi isolates (no visible characters).
const LRI = '\u2066', FSI = '\u2068', PDI = '\u2069';
const BRAND = /Archajon|Telegram|Stars/g;
const isolate = (v: string | number): string => (typeof v === 'number' ? `${LRI}${v}${PDI}` : `${FSI}${v}${PDI}`);

/**
 * Onboarding v2 (owner decision Q-M1, 2026-12-18; replaces ARCHA.32's "always Uzbek first"): the language the ACCOUNT says was chosen (in the bot or here, `saved`) comes first,
 * then this device's choice, then the Telegram app language if it is one of ours, else Uzbek.
 */
export function initialLang(stored: string | null, saved: string | null, telegram?: string | null): Lang {
  return pickLang(saved ?? stored ?? telegram ?? null);
}
