import { describe, expect, it } from 'vitest';
import { DICTS, LANGS, PLURALS, dirOf, pickLang, t, tn, type Key } from '../src/index.js';
import { read } from './helpers.js';

const keys = Object.keys(DICTS.uz) as Key[];
const tokens = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[0]).sort();

describe('i18n: one source for the bot and the Mini App', () => {
  it('uz, ru, en, kk, tg, tr and ar all exist and uz is the default', () => {
    expect([...LANGS]).toEqual(['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar']);
    expect(pickLang('xx')).toBe('uz');
    expect([pickLang('ru-RU'), pickLang('EN'), pickLang(''), pickLang(null)]).toEqual(['ru', 'en', 'uz', 'uz']);
  });
  it('every key exists in every language, non-empty, and no language has an extra key', () => {
    for (const l of LANGS) {
      expect(Object.keys(DICTS[l]).sort(), l).toEqual([...keys].sort());
      for (const k of keys) expect(t(l, k).trim().length > 0, `${l}.${k}`).toBe(true);
    }
  });
  it('every language carries the same {placeholders} and the same /commands as uz in every key', () => {
    for (const k of keys) {
      for (const l of LANGS.filter((x) => x !== 'uz')) {
        expect(tokens(t(l, k), /\{\w+\}/g), `${l}.${k} placeholders`).toEqual(tokens(t('uz', k), /\{\w+\}/g));
        expect(tokens(t(l, k), /\/[a-z]+/g), `${l}.${k} commands`).toEqual(tokens(t('uz', k), /\/[a-z]+/g));
      }
    }
  });
  it('ru, en, kk, tg, tr and ar are real translations, not a copy of uz (no fallback spread)', () => {
    for (const l of ['ru', 'en', 'kk', 'tg', 'tr', 'ar'] as const) {
      // uiTreeYou: 'Sen ({name})' is the same word in Turkish and Uzbek; the Namangan place name is written the same in Uzbek, English and Turkish
      const same = keys.filter((k) => k !== 'btnVideo' && k !== 'uiShareTelegram' && k !== 'uiRegion_namangan' && !(l === 'tr' && k === 'uiTreeYou') && t(l, k) === t('uz', k) && /\p{L}{4,}/u.test(t(l, k)));
      expect(same, l).toEqual([]);
    }
  });
  it('kk and tg are written in Cyrillic: no Latin word of 4+ letters outside the brand, commands and placeholders', () => {
    for (const l of ['kk', 'tg'] as const)
      for (const k of keys) {
        const text = t(l, k).replace(/\{\w+\}|\/\w+|@\w+|Archajon|Telegram|Stars|ID|OIDC/g, '');
        expect(text, `${l}.${k}`).not.toMatch(/[A-Za-z]{4,}/);
      }
  });
  it('kk and tg use their own letters (not copied from ru)', () => {
    expect(Object.values(DICTS.kk).join('')).toMatch(/[әіңғүұқөһ]/);
    expect(Object.values(DICTS.tg).join('')).toMatch(/[ғӣқӯҳҷ]/);
  });
  it('tr is Latin Turkish and ar is Arabic script: no Latin word of 4+ letters in ar outside the brand, commands and placeholders', () => {
    expect(Object.values(DICTS.tr).join('')).toMatch(/[çğıöşü]/);
    for (const k of keys) {
      const text = t('ar', k).replace(/\{\w+\}|\/\w+|@\w+|Archajon|Telegram|Stars|ID|OIDC|API|AI|Pro|URL|JSON|CSV|PDF|Wi-Fi/g, '');
      expect(text, `ar.${k}`).not.toMatch(/[A-Za-z]{4,}/);
      expect(text, `ar.${k}`).toMatch(/[\u0600-\u06FF]|^[^\p{L}]*$/u);
    }
  });
  it('ar is the only right-to-left language', () => {
    expect(LANGS.filter((l) => dirOf(l) === 'rtl')).toEqual(['ar']);
  });
  it('Arabic plural forms: all six categories, right form per count, {n} where a number is shown', () => {
    const forms = PLURALS.ar!;
    for (const [k, f] of Object.entries(forms) as [Key, Record<string, string>][]) {
      expect(Object.keys(f).sort(), k).toEqual(['few', 'many', 'one', 'other', 'two', 'zero']);
      for (const c of ['few', 'many', 'other']) expect(f[c], `${k}.${c}`).toContain('{n}');
      for (const c of ['zero', 'one', 'two']) expect(f[c], `${k}.${c}`).not.toContain('{n}');
      expect(tokens(f.other!, /\{\w+\}/g), `${k} other = dictionary text`).toEqual(tokens(t('ar', k), /\{\w+\}/g));
    }
    const cat = (n: number) => new Intl.PluralRules('ar').select(n);
    expect([0, 1, 2, 3, 10, 11, 99, 100, 102, 103, 111].map(cat)).toEqual(['zero', 'one', 'two', 'few', 'few', 'many', 'many', 'other', 'other', 'few', 'many']);
    expect(tn('ar', 'uiBalance', 1)).toBe('نقطة واحدة');
    expect(tn('ar', 'uiBalance', 2)).toBe('نقطتان');
    expect(tn('ar', 'uiBalance', 5)).toBe('{n} نقاط');
    expect(tn('ar', 'uiBalance', 15)).toBe('{n} نقطة');
    expect(tn('ar', 'uiBalance', 0)).toBe('لا نقاط');
    expect(tn('tr', 'uiBalance', 1)).toBe(t('tr', 'uiBalance'));
    expect(tn('tr', 'uiBalance', 5)).toBe(t('tr', 'uiBalance'));
    expect(tn('ar', 'uiQuestionOf', 3)).toBe(t('ar', 'uiQuestionOf'));
  });
  it('en and ru plural forms: the right noun per count, same {placeholders} as the dictionary text', () => {
    for (const lang of ['en', 'ru'] as const) {
      for (const [k, f] of Object.entries(PLURALS[lang]!) as [Key, Record<string, string>][]) {
        for (const [c, text] of Object.entries(f)) expect(tokens(text, /\{\w+\}/g), `${lang}.${k}.${c}`).toEqual(tokens(t(lang, k), /\{\w+\}/g));
      }
    }
    expect(tn('en', 'uiBalance', 1)).toBe('{n} point');
    expect(tn('en', 'uiBalance', 2)).toBe('{n} points');
    expect(tn('en', 'ltLeft', 1)).toContain('1 more letter today'.replace('1', '{n}'));
    expect(tn('ru', 'uiBalance', 1)).toBe('{n} балл');
    expect(tn('ru', 'uiBalance', 2)).toBe('{n} балла');
    expect(tn('ru', 'uiBalance', 5)).toBe('{n} баллов');
    expect(tn('ru', 'uiBalance', 11)).toBe('{n} баллов');
    expect(tn('ru', 'uiBalance', 21)).toBe('{n} балл');
    expect(tn('ru', 'uiBalance', 22)).toBe('{n} балла');
    expect(tn('ru', 'startPlayers', 1002)).toBe('👥 Уже сыграли {n} человека');
    expect(tn('ru', 'uiSendLimit', 1)).toBe('До {n} балла в сутки');
    // owner decision 104: the friends counter agrees with the count ("1 друг из 15", "2 друга из 15", "5 друзей из 15")
    expect(tn('ru', 'uiPlacesCount', 1)).toBe('{n} друг из {cap}');
    expect(tn('ru', 'uiPlacesCount', 3)).toBe('{n} друга из {cap}');
    expect(tn('ru', 'uiPlacesCount', 5)).toBe('{n} друзей из {cap}');
    expect(tn('ru', 'uiPlacesCount', 21)).toBe('{n} друг из {cap}');
    expect(tn('ar', 'uiPlacesCount', 1)).toBe('صديق واحد من {cap}');
    expect(tn('ar', 'uiPlacesCount', 2)).toBe('صديقان من {cap}');
    expect(tn('ar', 'uiPlacesCount', 4)).toBe('{n} أصدقاء من {cap}');
    expect(tn('ar', 'uiPlacesCount', 11)).toBe('{n} صديقًا من {cap}');
    expect(tn('uz', 'uiPlacesCount', 1)).toBe(t('uz', 'uiPlacesCount'));
  });
  it('the language-changed toast names the new language in that language, with the {lang} placeholder in all seven', () => {
    for (const lang of LANGS) expect(t(lang, 'uiLangChanged'), lang).toContain('{lang}');
    expect(t('uz', 'uiLangChanged')).toBe("Til o'zgartirildi: {lang}");
  });
  it('the letters box carries the same product term in every language (Maktublar, Письма, Letters, Хаттар, Мактубҳо, Mektuplar, الرسائل), never the old "wishes" word', () => {
    const term: Record<string, [RegExp, RegExp]> = {
      uz: [/maktub/i, /tilak/i], ru: [/письм|писем/i, /пожелан/i], en: [/letter/i, /wish/i], kk: [/хат/i, /тілек/i],
      tg: [/мактуб/i, /орзу/i], tr: [/mektu[pb]/i, /dilek/i], ar: [/رسائل|رسالة/, /أمني/],
    };
    for (const lang of LANGS) {
      const [good, bad] = term[lang]!;
      for (const k of ['maktub', 'help', 'btnLetters', 'nLettersOpened', 'btnOpenWishes', 'uiLettersHint', 'ptsItemLetter', 'uiNavLetters', 'ltHead'] as Key[]) {
        expect(t(lang, k), `${lang}.${k}`).toMatch(good);
        expect(t(lang, k), `${lang}.${k}`).not.toMatch(bad);
      }
    }
  });
  it('no text contains a template leftover such as ${...} or an unbalanced brace', () => {
    for (const l of LANGS) for (const k of keys) expect(t(l, k), `${l}.${k}`).not.toMatch(/\$\{|\{(?!\w+\})|(?<!\{\w{0,40})\}/);
  });
  it('the bot has no second copy of the texts: services/bot/src/i18n.ts only re-exports shared', () => {
    const src = read('services/bot/src/i18n.ts');
    expect(src).toContain("from '@archajon/shared'");
    expect(src).not.toMatch(/const (uz|ru|en)\b/);
  });
});
