// @vitest-environment jsdom
// decision 85: Profil keeps name, points, Til, Viloyat and the entry to Sozlamalar; the music, sound and theme rows live only in Sozlamalar.
// Arabic: the radio groups follow the app direction (Radix would otherwise set dir="ltr" on its own roots).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../i18n/translate.ts';
import { ToastProvider } from '../../ui/Toast.tsx';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../../api/index.ts', async () => {
  const { createApi } = await import('../../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../../i18n/index.tsx');
const { Profile, Settings } = await import('../Account.tsx');
const { ThemeRow } = await import('./parts.tsx');

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const ME = { id: 7, firstName: 'Anvar', username: 'anvar', region: 'samarqand', languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true, hidePhoto: false };
h.handler = (req) => {
  const path = new URL(req.url).pathname;
  if (path === '/v1/me') return json(ME);
  if (path === '/v1/me/balance') return json({ balance: 12 });
  if (path === '/v1/me/consents') return json({ required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: null, privacy: null, marketing: null }, accepted: true, age: { band: '18plus', allowed: true } });
  return json({ error: 'NOT_FOUND' });
};

const mount = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><I18nProvider><MemoryRouter><ToastProvider>{ui}</ToastProvider></MemoryRouter></I18nProvider></QueryClientProvider>);
};
const has = (name: string) => document.querySelector(`[data-name="${name}"]`) !== null;

beforeEach(() => { localStorage.setItem('archajon.lang', 'uz'); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('Profil and Sozlamalar content (decision 85)', () => {
  it('Profil keeps name, points, Til, Viloyat and the Sozlamalar entry, and no longer shows music, sound or theme rows', async () => {
    mount(<Profile />);
    await waitFor(() => { for (const n of ['profile.name', 'profile.balance', 'profile.language-row', 'profile.region-row', 'profile.settings-row']) expect(has(n)).toBe(true); });
    for (const n of ['sound.music-switch', 'sound.sfx-switch', 'settings.theme-toggle']) expect(has(n)).toBe(false);
  });

  it('the Sozlamalar entry of Profil shows the Settings title in the chosen language', async () => {
    mount(<Profile />);
    const row = await waitFor(() => document.querySelector('[data-name="profile.settings-row"]') as HTMLElement);
    expect(row.textContent).toContain(translate('uz', 'uiSettingsTitle'));
  });

  it('Sozlamalar keeps the music and sound switches and the theme, and says the language hint in the chosen language', async () => {
    mount(<Settings />);
    await waitFor(() => expect(has('sound.music-switch')).toBe(true));
    for (const n of ['sound.sfx-switch', 'settings.theme-toggle', 'settings.language-list']) expect(has(n)).toBe(true);
    expect(document.querySelector('[data-name="settings.language-note"]')?.textContent).toBe('Savollar tanlagan tilingda chiqadi.');
  });
});

describe('direction of the radio groups', () => {
  it('Arabic: the theme group carries dir="rtl" (the app direction), not the Radix default ltr', async () => {
    localStorage.setItem('archajon.lang', 'ar');
    mount(<ThemeRow />);
    const root = await waitFor(() => { const e = document.querySelector('[data-name="settings.theme-toggle"]'); expect(e).not.toBeNull(); return e as HTMLElement; });
    expect(root.getAttribute('dir')).toBe('rtl');
  });

  it('Uzbek: the same group is ltr', async () => {
    mount(<ThemeRow />);
    const root = await waitFor(() => { const e = document.querySelector('[data-name="settings.theme-toggle"]'); expect(e).not.toBeNull(); return e as HTMLElement; });
    expect(root.getAttribute('dir')).toBe('ltr');
  });
});
