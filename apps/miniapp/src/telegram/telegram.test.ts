import { describe, expect, it } from 'vitest';
import { initTelegram, schemeFromBg } from './index.ts';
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
  it('outside Telegram there is no initData and nothing throws', () => {
    expect(initTelegram()).toMatchObject({ initData: null, startParam: null, languageCode: null });
  });
});
