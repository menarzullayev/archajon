// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider, useI18n } from './index.tsx';

let api: ReturnType<typeof useI18n>;
function Probe() { api = useI18n(); return <p data-testid="lang">{api.lang}</p>; }
function TextProbe() { const { t } = useI18n(); return <p data-testid="text">{t('uiContinue')}</p>; }
const shown = () => screen.getByTestId('lang').textContent;
const mount = () => render(<I18nProvider><Probe /></I18nProvider>);
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('onboarding v2: which language the Mini App speaks', () => {
  it('nothing chosen anywhere: Uzbek, whatever the Telegram language is', () => {
    mount();
    expect(shown()).toBe('uz');
  });

  it('this device\'s choice is used', async () => {
    localStorage.setItem('archajon.lang', 'tr');
    mount();
    await screen.findByTestId('lang');
    expect(shown()).toBe('tr');
  });

  it('a stored non-uz language renders its own text after its dictionary loads', async () => {
    localStorage.setItem('archajon.lang', 'ru');
    render(<I18nProvider><TextProbe /></I18nProvider>);
    expect(await screen.findByText('Продолжить')).toBeTruthy();
  });

  it('a language the ACCOUNT says was chosen (in the bot, or on another device) beats the device; null (not chosen) changes nothing', async () => {
    localStorage.setItem('archajon.lang', 'tr');
    mount();
    await screen.findByTestId('lang');
    act(() => api.adopt(null));
    expect(shown()).toBe('tr');
    act(() => api.adopt('kk'));
    await waitFor(() => expect(shown()).toBe('kk'));
  });

  it('a choice made here afterwards is the newest word, saved on the device, and the older account value no longer overrides it', async () => {
    mount();
    act(() => api.adopt('kk'));
    await waitFor(() => expect(shown()).toBe('kk'));
    act(() => api.setLang('ar'));
    await waitFor(() => expect(shown()).toBe('ar'));
    expect(localStorage.getItem('archajon.lang')).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
  });
});
