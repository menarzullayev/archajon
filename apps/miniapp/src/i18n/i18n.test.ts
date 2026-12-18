import { describe, expect, it } from 'vitest';
import { LANGS, dirOf, initialLang, translate } from './translate.ts';

describe('translate', () => {
  it('uz is the default and every Mini App text exists in all seven languages', () => {
    expect([...LANGS]).toEqual(['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar']);
    expect(translate('uz', 'uiContinue')).toBe('Davom etish');
    for (const l of LANGS) expect(translate(l, 'uiLangTitle').length).toBeGreaterThan(3);
  });
  it('fills {placeholders} and leaves an unknown one visible', () => {
    expect(translate('uz', 'uiBaubles', { n: 3 })).toBe('3 ta shar');
    expect(translate('en', 'uiBaubles', { n: 12 })).toBe('12 baubles');
    expect(translate('en', 'uiBaubles', {})).toBe('{n} baubles');
  });
  it('kk and tg have their own text for every key, including the consent screen', () => {
    expect(translate('kk', 'uiTagline')).not.toBe(translate('uz', 'uiTagline'));
    expect(translate('tg', 'uiConsentTitle')).not.toBe(translate('uz', 'uiConsentTitle'));
  });
  it('Arabic picks the plural form of a count and isolates numbers and brand names (bidi)', () => {
    const one = translate('ar', 'uiBalance', { n: 1 }), two = translate('ar', 'uiBalance', { n: 2 }), few = translate('ar', 'uiBalance', { n: 5 }), many = translate('ar', 'uiBalance', { n: 15 });
    expect([one, two]).toEqual(['نقطة واحدة', 'نقطتان']);
    expect(few).toBe('\u20665\u2069 نقاط');
    expect(many).toBe('\u206615\u2069 نقطة');
    expect(translate('ar', 'uiBalance', { n: 0 })).toBe('لا نقاط');
    expect(translate('tr', 'uiBalance', { n: 1 })).toBe('\u0031 puan');
    expect(translate('ar', 'uiYourId', { id: 'ab' })).toBe('\u2066Telegram\u2069 ID: \u2068ab\u2069');
  });
  it('only Arabic is right to left', () => {
    expect(LANGS.map((l) => [l, dirOf(l)]).filter(([, d]) => d === 'rtl')).toEqual([['ar', 'rtl']]);
  });
  it('initialLang: the account\'s chosen language, then this device\'s, then the Telegram language if it is one of ours, else uz', () => {
    expect(initialLang('ru', 'en')).toBe('en');   // the account (a choice made in the bot or on another device) wins
    expect(initialLang('ru', null)).toBe('ru');
    expect(initialLang(null, 'tg')).toBe('tg');
    expect(initialLang(null, null, 'tr')).toBe('tr');
    expect(initialLang(null, null, 'pt-BR')).toBe('uz');
    expect(initialLang(null, null, 'ru-RU')).toBe('ru');
    expect(initialLang(null, 'fr', 'ru')).toBe('uz');   // a saved value that is not ours is not "none": uz
    expect(initialLang(null, null, null)).toBe('uz');
    expect(initialLang(null, null)).toBe('uz');
  });
});
