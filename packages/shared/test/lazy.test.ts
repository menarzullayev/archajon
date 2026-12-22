import { describe, expect, it } from 'vitest';
import { ru as ruUi } from '../src/i18n/ru.js';
import { botRu } from '../src/i18n/bot-ru.js';
import { DICTS } from '../src/i18n/index.js';
import { dictOf, isLoaded, loadLang, tnLazy } from '../src/i18n/lazy.js';

describe('lazy shared dictionaries', () => {
  it('uz is loaded from the start; other languages fall back to uz until loaded', () => {
    expect(isLoaded('uz')).toBe(true);
    expect(isLoaded('ru')).toBe(false);
    expect(dictOf('ru')).toBe(dictOf('uz'));
    expect(dictOf('ru').uiContinue).toBe(DICTS.uz.uiContinue);
  });
  it('loadLang loads a language once and dictOf returns its dictionary', async () => {
    await Promise.all([loadLang('ru'), loadLang('ru')]);
    expect(isLoaded('ru')).toBe(true);
    // the lazy dictionary is the UI texts only: the bot texts (bot-*.ts) stay out of the Mini App bundle
    expect(dictOf('ru')).toEqual(ruUi);
    expect(Object.keys(dictOf('ru')).filter((k) => !(k in ruUi))).toEqual([]);
    await loadLang('ru');
    expect(dictOf('ru')).toEqual(ruUi);
    expect(Object.keys(dictOf('ru')).some((k) => k in botRu)).toBe(false);
  });
  it('tnLazy picks the plural form after the language is loaded', async () => {
    await loadLang('ar');
    expect(tnLazy('ar', 'uiBalance', 2)).toBe('نقطتان');
    expect(tnLazy('ar', 'uiBalance', 5)).toBe('{n} نقاط');
  });
});

// the Mini App's entry (lazy.ts and the UI dictionaries it loads) must never import a bot-only text file
describe('bot texts stay out of the Mini App import graph', () => {
  it('lazy.ts, core.ts and the UI dictionaries import no bot-*.ts file', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const dir = fileURLToPath(new URL('../src/i18n/', import.meta.url));
    const files = ['lazy.ts', 'core.ts', 'uz.ts', 'ru.ts', 'en.ts', 'kk.ts', 'tg.ts', 'tr.ts', 'ar.ts'];
    for (const f of files) {
      const src = readFileSync(dir + f, 'utf8');
      expect(src.match(/from '\.\/bot-/g) ?? [], f).toEqual([]);
    }
  });
});
