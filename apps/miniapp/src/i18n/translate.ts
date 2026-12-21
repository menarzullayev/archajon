import { fillNamed } from '@archajon/shared/name-suffix';
import { dictOf, isRtl, pickLang, tnLazy, type Key, type Lang } from '@archajon/shared/i18n/lazy';

export { LANGS, LANG_NAMES, RTL_LANGS, dirOf, isRtl, pickLang, type Key, type Lang } from '@archajon/shared/i18n/lazy';

/** `{name}` placeholders are replaced from `vars`; a missing var stays visible so the gap is noticed. */
export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  // a count picks the plural form of languages that have one (Arabic); the others return the dictionary text
  const text = typeof vars?.n === 'number' ? tnLazy(lang, key, vars.n) : dictOf(lang)[key];
  const filled = vars ? fillNamed(text, vars, isRtl(lang) ? isolate : String) : text;   // a name with a suffix keeps reading as the name (idea 45)
  return isRtl(lang) ? filled.replace(BRAND, (b) => `${LRI}${b}${PDI}`) : filled;
}

// In right-to-left text numbers and brand names keep their own order: wrap them in bidi isolates (no visible characters).
const LRI = '\u2066', FSI = '\u2068', PDI = '\u2069';
const BRAND = /Archajon|Telegram|Stars/g;
const isolate = (v: string | number): string => (typeof v === 'number' ? `${LRI}${v}${PDI}` : `${FSI}${v}${PDI}`);

/**
 * Owner decision Q-N5 (2026-12-18; replaces Q-M1's "Telegram language"): the language the ACCOUNT says was chosen (in the bot or here, `saved`) comes first,
 * then this device's choice, else Uzbek. The Telegram app language is not used: the bot and the Mini App both start in Uzbek until someone chooses.
 */
export function initialLang(stored: string | null, saved: string | null): Lang {
  return pickLang(saved ?? stored ?? null);
}
