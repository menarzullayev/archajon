// @vitest-environment jsdom
// Decision 94: the AI studio — unavailable kinds are shown as "Tez kunda" and cannot be started; chips start on their first option; placeholders; history filter and empty state.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../ui/Toast.tsx';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { AiHub, AiNew, AiHistory } = await import('./Ai.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const calls: { method: string; path: string }[] = [];
const ALL_ON = { poem: true, ai_image: true, ai_video: true, greeting_video: true };
const avail = (kinds: Record<string, boolean>) => () => json({ kinds });
const route = (table: Record<string, () => Response>) => async (req: Request) => {
  const path = new URL(req.url).pathname;
  calls.push({ method: req.method, path });
  const f = table[`${req.method} ${path}`];
  return f ? f() : json({ error: 'NOT_FOUND' }, 404);
};
function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/ai', element: <AiHub /> }, { path: '/ai/new/:kind', element: <AiNew /> }, { path: '/ai/history', element: <AiHistory /> },
    { path: '/ai/job/:id', element: <p>job</p> }, { path: '/profile', element: <p>profile</p> },
  ], { initialEntries: [initial] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}
const el = (name: string) => document.querySelector(`[data-name="${name}"]`) as HTMLElement;

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); calls.length = 0; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('decision 94: AI studio', () => {
  it('a kind the worker cannot serve is a dimmed "Tez kunda" card with no price button and it cannot be opened or sent', async () => {
    h.handler = route({ 'GET /v1/jobs/availability': avail({ ...ALL_ON, ai_image: false, ai_video: false }) });
    mount('/ai');
    await waitFor(() => expect(screen.getAllByText('Tez kunda')).toHaveLength(2));
    expect((el('ai.kind-image-button') as HTMLButtonElement).disabled).toBe(true);
    expect((el('ai.kind-video-button') as HTMLButtonElement).disabled).toBe(true);
    expect(el('ai.kind-image-cost')).toBeNull();
    expect((el('ai.kind-poem-button') as HTMLButtonElement).disabled).toBe(false);
    expect(el('ai.kind-poem-make')).not.toBeNull();
    cleanup();
    mount('/ai/new/image');
    fireEvent.change(await screen.findByLabelText('Nima yaratamiz?'), { target: { value: 'archa' } });
    expect((screen.getByRole('button', { name: 'Yaratish' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('while the availability is not known yet, no kind can be started (no price shown as final, no tap)', async () => {
    h.handler = route({});
    mount('/ai');
    await waitFor(() => expect(el('ai.kind-image-button')).not.toBeNull());
    expect((el('ai.kind-image-button') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('Tez kunda')).toBeNull();
  });

  it('the chips of the poem and of Video tabrik start on their first option, and a chosen one stays chosen', async () => {
    h.handler = route({ 'GET /v1/jobs/availability': avail(ALL_ON) });
    mount('/ai/new/poem');
    await screen.findByLabelText('Nima yaratamiz?');
    expect(el('ai-new.pick-who-friend').getAttribute('aria-pressed')).toBe('true');
    expect(el('ai-new.tone-warm').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(el('ai-new.tone-warm'));
    expect(el('ai-new.tone-warm').getAttribute('aria-pressed')).toBe('true');
    cleanup();
    mount('/ai/new/greeting');
    await waitFor(() => expect(el('ai-new.who-friend')).not.toBeNull());
    expect(el('ai-new.who-friend').getAttribute('aria-pressed')).toBe('true');
  });

  it('the prompt shows the example of its kind as a placeholder (She\'r)', async () => {
    h.handler = route({ 'GET /v1/jobs/availability': avail(ALL_ON) });
    mount('/ai/new/poem');
    expect((await screen.findByLabelText('Nima yaratamiz?')).getAttribute('placeholder')).toBe('Masalan: Onamga Yangi yil tabrigi…');
  });

  it('the history has a Video tabrik filter, the title is the only "Yaratilganlar", and an empty history offers "She\'r yaratish" that opens the poem form', async () => {
    h.handler = route({ 'GET /v1/jobs': () => json({ jobs: [], nextCursor: null }) });
    const r = mount('/ai/history');
    await screen.findByRole('button', { name: 'Video tabrik' });
    expect(screen.getAllByText('Yaratilganlar')).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: "She'r yaratish" }));
    await waitFor(() => expect(r.state.location.pathname).toBe('/ai/new/poem'));
  });
});
