import { describe, expect, it } from 'vitest';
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
    expect(dictOf('ru')).toEqual(DICTS.ru);
    await loadLang('ru');
    expect(dictOf('ru')).toEqual(DICTS.ru);
  });
  it('tnLazy picks the plural form after the language is loaded', async () => {
    await loadLang('ar');
    expect(tnLazy('ar', 'uiBalance', 2)).toBe('نقطتان');
    expect(tnLazy('ar', 'uiBalance', 5)).toBe('{n} نقاط');
  });
});
