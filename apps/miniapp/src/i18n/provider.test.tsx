// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider, useI18n } from './index.tsx';

let api: ReturnType<typeof useI18n>;
function Probe() { api = useI18n(); return <p data-testid="lang">{api.lang}</p>; }
const shown = () => screen.getByTestId('lang').textContent;
const mount = (telegramLang?: string | null) => render(<I18nProvider telegramLang={telegramLang ?? null}><Probe /></I18nProvider>);
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('onboarding v2: which language the Mini App speaks', () => {
  it('nothing chosen anywhere: the Telegram language if it is one of ours, else Uzbek', () => {
    mount('ru-RU');
    expect(shown()).toBe('ru');
    cleanup();
    mount('pt-BR');
    expect(shown()).toBe('uz');
    cleanup();
    mount(null);
    expect(shown()).toBe('uz');
  });

  it('this device\'s choice beats the Telegram language', () => {
    localStorage.setItem('archajon.lang', 'tr');
    mount('ru');
    expect(shown()).toBe('tr');
  });

  it('a language the ACCOUNT says was chosen (in the bot, or on another device) beats the device and Telegram; null (not chosen) changes nothing', () => {
    localStorage.setItem('archajon.lang', 'tr');
    mount('ru');
    act(() => api.adopt(null));
    expect(shown()).toBe('tr');
    act(() => api.adopt('kk'));
    expect(shown()).toBe('kk');
  });

  it('a choice made here afterwards is the newest word, saved on the device, and the older account value no longer overrides it', () => {
    mount('ru');
    act(() => api.adopt('kk'));
    expect(shown()).toBe('kk');
    act(() => api.setLang('ar'));
    expect(shown()).toBe('ar');
    expect(localStorage.getItem('archajon.lang')).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });
});
