// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { I18nProvider } from '../i18n/index.tsx';
import { resetOnboarding } from '../state/onboarding.ts';
import { About } from './Account.tsx';
import { Age } from './Age.tsx';
import { Consent } from './Consent.tsx';
import { Under13 } from './Under13.tsx';

// FLOWS-2: the screens now call the API (through state/compliance.ts); the sign-in is ready and the API is a recorder that answers like the server
const seen: { method: string; path: string; body?: unknown }[] = [];
const legal = vi.hoisted(() => ({ opened: [] as string[][] }));
vi.mock('../flows/legal.ts', async (orig) => ({ ...(await orig<typeof import('../flows/legal.ts')>()), openLegal: (kind: string, lang: string) => { legal.opened.push([kind, lang]); } }));
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));
vi.mock('../api/index.ts', () => ({
  api: {
    GET: async (path: string) => { seen.push({ method: 'GET', path }); return { data: { required: { terms: 'v1', privacy: 'v1', marketing: 'v1' }, age: { band: null, allowed: false } }, response: { status: 200 } }; },
    POST: async (path: string, o: { body: unknown }) => { seen.push({ method: 'POST', path, body: o.body }); return { data: { id: 1, created: true }, response: { status: 201 } }; },
    PUT: async (path: string, o: { body: { band: string } }) => { seen.push({ method: 'PUT', path, body: o.body }); const u = o.body.band === 'under13'; return { data: { band: o.body.band, allowed: !u, blocked: u }, response: { status: 200 } }; },
  },
}));

function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/consent', element: <Consent /> }, { path: '/age', element: <Age /> }, { path: '/about', element: <About /> }, { path: '/under-13', element: <Under13 /> }, { path: '/home', element: <p>home</p> }, { path: '/language', element: <p>language</p> },
  ], { initialEntries: [initial] });
  render(<I18nProvider><RouterProvider router={router} /></I18nProvider>);
  return router;
}
beforeEach(() => { seen.length = 0; legal.opened.length = 0; localStorage.clear(); resetOnboarding(); localStorage.setItem('archajon.lang', 'uz'); });
afterEach(cleanup);

describe('first-flow screens (Uzbek copy)', () => {
  it('consent: Davom etish stays disabled until both boxes are ticked, then moves on', async () => {
    const r = mount('/consent');
    const go = screen.getByRole('button', { name: 'Davom etish' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Maxfiylik siyosati/ }));
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Foydalanish shartlari/ }));
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(r.state.location.pathname).toBe('/age'));
    expect(seen.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ kind: 'terms', version: 'v1', granted: true }, { kind: 'privacy', version: 'v1', granted: true }]);
  });
  it('consent: both links lead to the published page of the chosen language and open through openLegal, not as a plain navigation', () => {
    mount('/consent');
    for (const [name, kind] of [[/Maxfiylik siyosati/, 'privacy'], [/Foydalanish shartlari/, 'terms']] as const) {
      const a = screen.getAllByRole('link').find((l) => name.test(l.getAttribute('aria-label') ?? ''))!;
      expect(a.getAttribute('href')).toBe(`${window.location.origin}/${kind}/uz`);
      expect(fireEvent.click(a)).toBe(false);   // default prevented: Telegram opens it
    }
    expect(legal.opened).toEqual([['privacy', 'uz'], ['terms', 'uz']]);
  });
  it('about: the privacy policy and terms of use are listed with their own labels and open the same way', () => {
    mount('/about');
    fireEvent.click(screen.getByRole('link', { name: 'Maxfiylik siyosati' }));
    fireEvent.click(screen.getByRole('link', { name: 'Foydalanish shartlari' }));
    expect(legal.opened).toEqual([['privacy', 'uz'], ['terms', 'uz']]);
  });
  it('age 13-15 is stored and enters the app', async () => {
    const r = mount('/age');
    fireEvent.click(screen.getByRole('radio', { name: '13–15' }));
    fireEvent.click(screen.getByRole('button', { name: 'Davom etish' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/home'));
    expect(localStorage.getItem('archajon.onboarding')).toContain('"age":"13"');
    expect(seen.at(-1)).toEqual({ method: 'PUT', path: '/v1/me/age', body: { band: '13_15' } });
  });
  it('under 13 goes to the stop screen and nothing about the age is stored', async () => {
    const r = mount('/age');
    fireEvent.click(screen.getByRole('radio', { name: '13 dan kichik' }));
    fireEvent.click(screen.getByRole('button', { name: 'Davom etish' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/under-13'));
    expect(localStorage.getItem('archajon.onboarding')).toBeNull();
    expect(seen.at(-1)).toEqual({ method: 'PUT', path: '/v1/me/age', body: { band: 'under13' } });   // the server wipes the account on the spot
    expect(screen.getByText(/Hech qanday ma'lumotingiz saqlanmadi/)).toBeTruthy();
    expect(screen.getByText(/Yoshingiz haqidagi javob ham o'chirildi/)).toBeTruthy();
  });
  it('under 13: "Yoshni qayta tanlash" goes back to the age step', async () => {
    const r = mount('/under-13');
    fireEvent.click(screen.getByRole('button', { name: 'Yoshni qayta tanlash' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/age'));
  });
});
