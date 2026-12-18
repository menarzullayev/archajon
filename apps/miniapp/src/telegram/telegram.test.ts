import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHROME_COLORS, initTelegram, paintChrome, screenMode, setScreenMode, telegramFirstName, telegramLanguage, wantsFullscreen } from './index.ts';
import { pickScheme } from '../ui/Toggles.tsx';

describe('Telegram helpers', () => {
  it('pickScheme: the stored choice, else dark (Telegram\'s own scheme no longer decides, 2026-12-19)', () => {
    expect(pickScheme('light')).toBe('light');
    expect(pickScheme('dark')).toBe('dark');
    expect(pickScheme(null)).toBe('dark');
    expect(pickScheme('weird')).toBe('dark');
  });
  it('telegramFirstName reads user.first_name, trimmed; null when missing, blank or broken', () => {
    const user = (u: object) => `user=${encodeURIComponent(JSON.stringify(u))}&auth_date=1`;
    expect(telegramFirstName(user({ id: 1, first_name: ' Aziz ' }))).toBe('Aziz');
    expect(telegramFirstName(user({ id: 1, first_name: '  ' }))).toBeNull();
    expect(telegramFirstName(user({ id: 1 }))).toBeNull();
    expect(telegramFirstName('user=%7Bbroken')).toBeNull();
    expect(telegramFirstName(null)).toBeNull();
  });
  it('screen mode: full screen only on the Archa tab by default, everywhere or never when chosen', () => {
    localStorage.removeItem('archajon.screen');
    expect(screenMode()).toBe('tree');
    expect(wantsFullscreen('tree', '/home')).toBe(true);
    expect(wantsFullscreen('tree', '/board')).toBe(false);
    expect(wantsFullscreen('all', '/board')).toBe(true);
    expect(wantsFullscreen('off', '/home')).toBe(false);
    setScreenMode('all'); expect(screenMode()).toBe('all');
    localStorage.setItem('archajon.screen', 'junk'); expect(screenMode()).toBe('tree');
    localStorage.removeItem('archajon.screen');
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
