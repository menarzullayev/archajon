import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHROME_COLORS, initTelegram, paintChrome, schemeFromBg, telegramLanguage } from './index.ts';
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
  it('ARCHA.65: the header, background and bottom bar colours are the theme background from tokens.css', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8');
    const dark = /:root[^{]*\{[^}]*--c-bg:\s*(#[0-9A-Fa-f]{6})/.exec(css)?.[1];
    const light = /\[data-theme='light'\]\s*\{[^}]*--c-bg:\s*(#[0-9A-Fa-f]{6})/.exec(css)?.[1];
    expect(CHROME_COLORS).toEqual({ dark, light });
    const calls: string[] = [];
    const setter = (name: string, available = true) => Object.assign((c: string) => { calls.push(`${name}:${c}`); }, { isAvailable: () => available });
    paintChrome('light', { setHeaderColor: setter('header'), setBackgroundColor: setter('bg'), setBottomBarColor: setter('bottom', false) } as never);
    expect(calls).toEqual(['header:#F3FBFB', 'bg:#F3FBFB']);
    const throwing = Object.assign(() => { throw new Error('old client'); }, { isAvailable: () => true });
    expect(() => paintChrome('dark', { setHeaderColor: throwing, setBackgroundColor: setter('bg'), setBottomBarColor: setter('bottom') } as never)).not.toThrow();
    expect(calls.slice(-2)).toEqual(['bg:#012727', 'bottom:#012727']);
  });
  it('outside Telegram there is no initData and nothing throws', () => {
    expect(initTelegram()).toMatchObject({ initData: null, startParam: null });
  });
});
