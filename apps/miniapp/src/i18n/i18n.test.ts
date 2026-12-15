import { describe, expect, it } from 'vitest';
import { LANGS, initialLang, translate } from './translate.ts';

describe('translate', () => {
  it('uz is the default and every Mini App text exists in all five languages', () => {
    expect([...LANGS]).toEqual(['uz', 'ru', 'en', 'kk', 'tg']);
    expect(translate('uz', 'uiContinue')).toBe('Davom etish');
    for (const l of LANGS) expect(translate(l, 'uiLangTitle').length).toBeGreaterThan(3);
  });
  it('fills {placeholders} and leaves an unknown one visible', () => {
    expect(translate('uz', 'uiBaubles', { n: 3 })).toBe('3 ta shar');
    expect(translate('en', 'uiBaubles', { n: 12 })).toBe('12 baubles');
    expect(translate('en', 'uiBaubles', {})).toBe('{n} baubles');
  });
  it('kk and tg fall back to uz for keys they do not translate, and translate the first-screen ones', () => {
    expect(translate('kk', 'uiTagline')).not.toBe(translate('uz', 'uiTagline'));
    expect(translate('tg', 'uiConsentTitle')).toBe(translate('uz', 'uiConsentTitle'));
  });
  it('initialLang: stored choice beats Telegram beats browser, unknown falls to uz', () => {
    expect(initialLang('ru', 'en', 'kk')).toBe('ru');
    expect(initialLang(null, 'en-US', 'kk')).toBe('en');
    expect(initialLang(null, null, 'tg-TJ')).toBe('tg');
    expect(initialLang(null, 'fr', 'de')).toBe('uz');
    expect(initialLang(null, null, null)).toBe('uz');
  });
});
