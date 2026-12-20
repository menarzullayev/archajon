// @vitest-environment jsdom
import { formatDate } from '../i18n/format.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  handler: null as unknown as (req: Request) => Response | Promise<Response>,
  restricted: false,
}));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready', restricted: h.restricted }, retry: () => {}, launch: { startParam: null } }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Blocked } = await import('./Account.tsx');
const { ToastProvider } = await import('../ui/Toast.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ban = (over: Record<string, unknown> = {}) => ({
  id: 5, kind: 'ban', targetKind: 'user', reason: 'Spam yuborish', expiresAt: null, createdAt: '2026-12-10T10:00:00Z', appealStatus: null, ...over,
});
const moderation = (actions: unknown[]) => {
  h.handler = async (req) => {
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/v1/me/moderation') return json({ actions });
    if (req.method === 'POST' && path === '/v1/moderation/5/appeal') return json({ id: 9, status: 'open' }, 201);
    return json({ error: 'NOT_FOUND' }, 404);
  };
};

function mount() {
  const router = createMemoryRouter([{ path: '/blocked', element: <Blocked /> }, { path: '/profile', element: <div>profile-screen</div> }], { initialEntries: ['/blocked'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}

beforeEach(() => { localStorage.clear(); localStorage.setItem('archajon.lang', 'uz'); h.restricted = false; });
afterEach(cleanup);

describe('decision 87: account status (Hisob holati)', () => {
  it('active: no restriction, so the page says the account is fine and nothing about rule breaking', async () => {
    moderation([]);
    mount();
    expect(await screen.findByText("✅ Hisobing faol. Cheklov yo'q.")).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(/qoidalar buzilgani/i)).toBeNull();
    expect(screen.queryByText(/cheklov qo'yilgan/i)).toBeNull();
  });

  it('restricted: reason, start date, "Muddatsiz", what is limited, and the appeal form wired to the appeal call', async () => {
    h.restricted = true;
    moderation([ban()]);
    mount();
    expect(await screen.findByText("Hisobingga cheklov qo'yilgan")).toBeTruthy();
    expect(screen.getByText('Spam yuborish')).toBeTruthy();
    expect(screen.getByText('Muddatsiz')).toBeTruthy();
    expect(screen.getByText(formatDate('2026-12-10T10:00:00Z', 'uz'))).toBeTruthy();   // decision 90: the app language and the day first
    expect(screen.getByText("Hozir faqat apellyatsiya yuborish va shaxsiy ma'lumotlaringni yuklab olish mumkin.")).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Apellyatsiya yuborish' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Men spam yubormaganman' } });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(screen.getByText('Apellyatsiya yuborildi', { exact: false })).toBeTruthy());
  });

  it('appeal pending: says the appeal is under review and offers no form', async () => {
    h.restricted = true;
    moderation([ban({ appealStatus: 'open' })]);
    mount();
    expect(await screen.findByText("Apellyatsiyang ko'rib chiqilmoqda")).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apellyatsiya yuborish' })).toBeNull();
  });
});
