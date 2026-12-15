import { describe, expect, it } from 'vitest';
import { DICTS, LANGS, pickLang, t, type Key } from '../src/index.js';
import { read } from './helpers.js';

const keys = Object.keys(DICTS.uz) as Key[];
const tokens = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[0]).sort();

describe('i18n: one source for the bot and the Mini App', () => {
  it('uz, ru, en, kk and tg all exist and uz is the default', () => {
    expect([...LANGS]).toEqual(['uz', 'ru', 'en', 'kk', 'tg']);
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
  it('ru, en, kk and tg are real translations, not a copy of uz (no fallback spread)', () => {
    for (const l of ['ru', 'en', 'kk', 'tg'] as const) {
      const same = keys.filter((k) => k !== 'btnVideo' && t(l, k) === t('uz', k) && /\p{L}{4,}/u.test(t(l, k)));
      expect(same, l).toEqual([]);
    }
  });
  it('kk and tg are written in Cyrillic: no Latin word of 4+ letters outside the brand, commands and placeholders', () => {
    for (const l of ['kk', 'tg'] as const)
      for (const k of keys) {
        const text = t(l, k).replace(/\{\w+\}|\/\w+|Archajon|Telegram|Stars|ID|OIDC/g, '');
        expect(text, `${l}.${k}`).not.toMatch(/[A-Za-z]{4,}/);
      }
  });
  it('kk and tg use their own letters (not copied from ru)', () => {
    expect(Object.values(DICTS.kk).join('')).toMatch(/[әіңғүұқөһ]/);
    expect(Object.values(DICTS.tg).join('')).toMatch(/[ғӣқӯҳҷ]/);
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
