// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Achievements } = await import('./Achievements.tsx');
const { translate } = await import('../i18n/translate.ts');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const tree = (level: string, guessCount: number) => { h.handler = async (req) => (new URL(req.url).pathname === '/v1/trees/me' ? json({ id: '11111111-1111-4111-8111-111111111111', title: 'Archam', level, guessCount }) : json({ error: 'NOT_FOUND' }, 404)); };

function mount() {
  const router = createMemoryRouter([{ path: '/achievements', element: <Achievements /> }, { path: '/create', element: <p>create</p> }], { initialEntries: ['/achievements'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><RouterProvider router={router} /></I18nProvider></QueryClientProvider>);
  return router;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); });
afterEach(cleanup);

describe('achievements: tiles and the level celebration', () => {
  it('celebrates a new level once, then stays on the tiles', async () => {
    tree('silver', 10);
    mount();
    expect(await screen.findByRole('dialog', { name: 'Tabriklaymiz!' })).toBeTruthy();
    expect(screen.getByText('Kumush daraja!')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Davom etish' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('archajon.level-seen')).toBe('silver');
    expect(screen.getAllByText('Ochildi')).toHaveLength(2); // plain and silver are unlocked
    expect(screen.getByText('10/25')).toBeTruthy(); // diamond tile, locked
    cleanup();
    mount(); // reopening the screen does not celebrate the same level again
    await screen.findAllByText('Ochildi');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows no celebration for a plain level', async () => {
    tree('plain', 1);
    mount();
    await screen.findByText('Oddiy', { selector: '[data-name="achievements.tile-name"]' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not celebrate a level below the one already seen', async () => {
    localStorage.setItem('archajon.level-seen', 'gold');
    tree('silver', 4);
    mount();
    await screen.findAllByText('Ochildi');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('never shows more friends than a locked level needs (current above goal)', async () => {
    tree('plain', 5); // the level lags the count: the silver tile (goal 3) is locked with 5 friends
    mount();
    await screen.findByText('Oddiy', { selector: '[data-name="achievements.tile-name"]' });
    expect(screen.getByText('3/3')).toBeTruthy(); // clamped to the goal
    expect(screen.getByText('5/10')).toBeTruthy(); // gold, goal 10: the real count
    expect(screen.queryByText('5/3')).toBeNull();
  });
});

describe('achievements: no tree yet (decision 91)', () => {
  beforeEach(() => { h.handler = async () => json({ error: 'NOT_FOUND' }, 404); });

  it('shows the hint, the four level tiles (Oddiy open as the start, the rest locked at 0 of their goal) and a gold button to make a tree', async () => {
    mount();
    expect(await screen.findByText(translate('uz', 'uiAchHint'))).toBeTruthy();
    expect(document.querySelectorAll('[data-name="achievements.tile"]')).toHaveLength(4);
    const states = [...document.querySelectorAll('[data-name="achievements.tile-state"]')].map((e) => e.textContent);
    expect(states).toEqual([translate('uz', 'uiAchUnlocked'), '0/3', '0/10', '0/25']);
    expect(screen.getByText('Oddiy')).toBeTruthy();
    expect(screen.queryByText('Avval archa yasa')).toBeNull();
  });

  it('the button opens the tree-creation route that Home uses', async () => {
    const router = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Archamni yasash' }));
    expect(router.state.location.pathname).toBe('/create');
  });
});
