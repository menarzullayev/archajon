// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../i18n/index.tsx';
import { Radio } from './Radio.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); document.documentElement.removeAttribute('dir'); });

// decision 85: a Radix radio group takes its direction from the app language, not from its own default (ltr)
describe('Radio.Root direction', () => {
  it.each([['ar', 'rtl'], ['uz', 'ltr']] as const)('lang %s gives dir=%s on the group', async (lang, dir) => {
    localStorage.setItem('archajon.lang', lang);
    render(<I18nProvider><Radio.Root aria-label="pick" value="a"><Radio.Item value="a" aria-label="one"><Radio.Indicator /></Radio.Item></Radio.Root></I18nProvider>);
    expect((await screen.findByRole('radiogroup', { name: 'pick' })).getAttribute('dir')).toBe(dir);
  });
});
