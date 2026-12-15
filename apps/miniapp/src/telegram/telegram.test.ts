import { describe, expect, it } from 'vitest';
import { initTelegram, schemeFromBg, telegramLanguage } from './index.ts';
import { pickScheme } from '../ui/Toggles.tsx';

describe('Telegram helpers', () => {
  it('schemeFromBg: dark and light backgrounds, garbage is unknown', () => {
    expect(schemeFromBg('#17212b')).toBe('dark');
    expect(schemeFromBg('#ffffff')).toBe('light');
    expect(schemeFromBg('nope')).toBeNull();
    expect(schemeFromBg(undefined)).toBeNull();
  });
  it('pickScheme: stored choice, then Telegram, then dark by default', () => {
    expect(pickScheme('light', 'dark')).toBe('light');
    expect(pickScheme(null, 'light')).toBe('light');
    expect(pickScheme('weird', null)).toBe('dark');
  });
  it('telegramLanguage reads user.language_code from initData, null when missing or broken', () => {
    const user = encodeURIComponent(JSON.stringify({ id: 1, language_code: 'ru' }));
    expect(telegramLanguage(`user=${user}&auth_date=1`)).toBe('ru');
    expect(telegramLanguage('auth_date=1')).toBeNull();
    expect(telegramLanguage('user=%7Bbroken')).toBeNull();
    expect(telegramLanguage(null)).toBeNull();
  });
  it('outside Telegram there is no initData and nothing throws', () => {
    expect(initTelegram()).toMatchObject({ initData: null, startParam: null });
  });
});
