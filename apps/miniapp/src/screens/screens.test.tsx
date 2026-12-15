// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { I18nProvider } from '../i18n/index.tsx';
import { resetOnboarding } from '../state/onboarding.ts';
import { Age } from './Age.tsx';
import { Consent } from './Consent.tsx';
import { Under13 } from './Under13.tsx';

function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/consent', element: <Consent /> }, { path: '/age', element: <Age /> }, { path: '/under-13', element: <Under13 /> }, { path: '/home', element: <p>home</p> }, { path: '/language', element: <p>language</p> },
  ], { initialEntries: [initial] });
  render(<I18nProvider telegramLang="uz"><RouterProvider router={router} /></I18nProvider>);
  return router;
}
beforeEach(() => { localStorage.clear(); resetOnboarding(); localStorage.setItem('archajon.lang', 'uz'); });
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
  });
  it('age 13-15 is stored and enters the app', async () => {
    const r = mount('/age');
    fireEvent.click(screen.getByRole('radio', { name: '13–15' }));
    fireEvent.click(screen.getByRole('button', { name: 'Davom etish' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/home'));
    expect(localStorage.getItem('archajon.onboarding')).toContain('"age":"13"');
  });
  it('under 13 goes to the stop screen and nothing about the age is stored', async () => {
    const r = mount('/age');
    fireEvent.click(screen.getByRole('radio', { name: '13 dan kichik' }));
    fireEvent.click(screen.getByRole('button', { name: 'Davom etish' }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/under-13'));
    expect(localStorage.getItem('archajon.onboarding')).toBeNull();
    expect(screen.getByText(/Hech qanday ma'lumotingiz saqlanmadi/)).toBeTruthy();
  });
});
