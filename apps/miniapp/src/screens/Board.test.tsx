// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast.tsx';

// decision 96: the Reyting tabs (region without a chosen region, empty board, the map keeps the period selector)
const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));
vi.mock('../ui/ownAvatar.ts', () => ({ useOwnAvatar: () => ({ photo: null, name: 'Anvar' }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Board } = await import('./Board.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ME_NO_REGION = { id: 7, firstName: 'Anvar', username: 'anvar', region: null, languageCode: 'uz', timezone: 'Asia/Tashkent', hasTree: true };
const EMPTY_BOARD = { category: 'points', period: 'today', computedAt: null, me: { rank: null, score: 0, treeId: null, title: null, listed: false }, entries: [] };
const PLACES = { places: [], me: null };

function mount() {
  const router = createMemoryRouter([{ path: '/board', element: <Board /> }, { path: '/region', element: <p>region</p> }, { path: '/create', element: <p>create</p> }], { initialEntries: ['/board'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); });
afterEach(cleanup);

describe('reyting (decision 96)', () => {
  it('Hudud with no region: one message and one button to the region page; no error, no retry, no ranking request', async () => {
    const asked: string[] = [];
    h.handler = (req) => {
      const path = new URL(req.url).pathname;
      asked.push(req.url);
      if (path === '/v1/me') return json(ME_NO_REGION);
      return json({ error: 'NOT_FOUND' }, 404);
    };
    const router = mount();
    fireEvent.click(await screen.findByRole('radio', { name: 'Hudud' }));
    expect(await screen.findByText("Viloyatingni tanla.")).toBeTruthy();
    expect(screen.queryByText('Qayta urinish')).toBeNull();
    expect(asked.some((u) => u.includes('category=region'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Viloyatni tanlash' }));
    expect(router.state.location.pathname).toBe('/region');
  });

  it('an empty board: one message "Hozircha reytingda natijalar yo\'q." and a gold "Archamni yasash" button, no duplicate card', async () => {
    h.handler = (req) => {
      const path = new URL(req.url).pathname;
      if (path === '/v1/me') return json({ ...ME_NO_REGION, region: 'samarqand' });
      if (path.startsWith('/v1/leaderboard/places')) return json(PLACES);
      if (path.startsWith('/v1/leaderboard')) return json(EMPTY_BOARD);
      return json({ error: 'NOT_FOUND' }, 404);
    };
    const router = mount();
    expect(await screen.findByText("Hozircha reytingda natijalar yo'q.")).toBeTruthy();
    expect(screen.queryByText('Reyting hali bo\'sh')).toBeNull();
    expect(screen.queryByText('Reytingga kirish uchun archa yarat')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Archamni yasash' }));
    expect(router.state.location.pathname).toBe('/create');
  });

  it('the map tab keeps the Bugun / Hafta / Hammasi selector', async () => {
    h.handler = (req) => {
      const path = new URL(req.url).pathname;
      if (path === '/v1/me') return json({ ...ME_NO_REGION, region: 'samarqand' });
      if (path.startsWith('/v1/leaderboard/places')) return json({ places: [{ region: 'samarqand', trees: 2, score: 5 }], me: { region: 'samarqand' } });
      if (path.startsWith('/v1/leaderboard')) return json(EMPTY_BOARD);
      return json({ error: 'NOT_FOUND' }, 404);
    };
    mount();
    fireEvent.click(await screen.findByRole('radio', { name: 'Xarita' }));
    await waitFor(() => expect(document.querySelector('[data-name="board.periods"]')).not.toBeNull());
  });
});
