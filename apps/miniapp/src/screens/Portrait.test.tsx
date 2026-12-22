// @vitest-environment jsdom
// Idea 20 screen: under 5 answers only the count is shown; once ready, the overall line and each question's two picks (never any name).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Portrait } = await import('./Portrait.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const TREE = '11111111-1111-4111-8111-111111111111';

function serve(portrait: unknown) {
  h.handler = async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/v1/trees/me') return json({ id: TREE, title: 'Archam' });
    if (path === `/v1/trees/${TREE}/portrait`) return json(portrait);
    return json({ error: 'NOT_FOUND' }, 404);
  };
}

function mount() {
  const router = createMemoryRouter([{ path: '/portrait', element: <Portrait /> }], { initialEntries: ['/portrait'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><RouterProvider router={router} /></I18nProvider></QueryClientProvider>);
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); });
afterEach(cleanup);

describe('Portrait screen (idea 20)', () => {
  it('under 5 answers: only how many are still needed, nothing about the friends', async () => {
    serve({ ready: false, answers: 3, need: 5 });
    mount();
    expect(await screen.findByText(/Yana 2 ta javob kerak \(hozir 3 ta\)/)).toBeTruthy();
    expect(document.querySelectorAll('[data-name="portrait.question"]').length).toBe(0);
  });

  it('ready: the overall line and, per question, the owner\'s pick and the friends\' most common pick', async () => {
    serve({ ready: true, answers: 6, overall: 'majority', questions: [
      { position: 1, body: 'Qaysi rang?', options: ['qizil', 'ko\'k', 'yashil', 'sariq'], ownerOption: 1, friendsTopOption: 2 },
    ] });
    mount();
    expect(await screen.findByText('Do\'stlaringning ko\'pchiligi seni yaxshi biladi.')).toBeTruthy();
    const q = document.querySelector('[data-name="portrait.question"]')!;
    expect(q.textContent).toContain('Qaysi rang?');
    expect(q.textContent).toContain('Sen: ko\'k');
    expect(q.textContent).toContain('Do\'stlar ko\'pincha: yashil');
  });
});
