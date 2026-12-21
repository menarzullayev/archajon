// @vitest-environment jsdom
// decision 92: Hamyon keeps the money actions; Ballar opens with the earn block and has no Pro tab; one Pro page; the texts of the promo, history and refund.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
const { Wallet, Promo, Refund, Transactions } = await import('./Money.tsx');
const { Store } = await import('./Store.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const gate = { required: { terms: 'v', privacy: 'v', marketing: 'v' }, consents: { terms: null, privacy: null, marketing: null }, accepted: true, age: { band: '18plus', allowed: true } };
const pro = (active: boolean) => json({ pro: { active, until: active ? '2031-02-01T00:00:00.000Z' : null }, items: [] });
const route = (table: Record<string, () => Response>) => async (req: Request) => {
  const path = new URL(req.url).pathname;
  if (req.method === 'GET' && path === '/v1/me/consents') return json(gate);
  return (table[`${req.method} ${path}`] ?? (() => json({ error: 'NOT_FOUND' }, 404)))();
};

function mount(initial: string) {
  const router = createMemoryRouter([
    { path: '/wallet', element: <Wallet /> }, { path: '/store', element: <Store /> }, { path: '/pro', element: <p>pro page</p> },
    { path: '/promo', element: <Promo /> }, { path: '/refund', element: <Refund /> }, { path: '/transactions', element: <Transactions /> },
    { path: '/send', element: <p>send</p> },
  ], { initialEntries: [initial] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}

beforeEach(() => { localStorage.setItem('archajon.lang', 'uz'); });
afterEach(() => { cleanup(); localStorage.clear(); });

const balance = (n: number) => () => json({ balance: n });

describe('Hamyon (/wallet)', () => {
  it('the Pro tile offers the subscription while Pro is off, and manages it while Pro is on', async () => {
    h.handler = route({ 'GET /v1/me/balance': balance(12), 'GET /v1/me/entitlements': () => pro(false) });
    mount('/wallet');
    expect(await screen.findByRole('button', { name: 'Pro obunasini olish' })).toBeTruthy();
    cleanup();
    h.handler = route({ 'GET /v1/me/balance': balance(12), 'GET /v1/me/entitlements': () => pro(true) });
    mount('/wallet');
    expect(await screen.findByRole('button', { name: 'Pro obunasini boshqarish' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pro obunasini olish' })).toBeNull();
  });

  it('the store tile is still the primary "Sotib olish" and leads to Ballar', async () => {
    h.handler = route({ 'GET /v1/me/balance': balance(12), 'GET /v1/me/entitlements': () => pro(false) });
    mount('/wallet');
    const buy = await screen.findByRole('button', { name: 'Sotib olish' });
    expect(buy.getAttribute('data-name')).toBe('wallet.link-store');
  });

  it('a zero balance shows the link to the earn block; a positive one does not', async () => {
    h.handler = route({ 'GET /v1/me/balance': balance(0), 'GET /v1/me/entitlements': () => pro(false) });
    const router = mount('/wallet');
    fireEvent.click(await screen.findByRole('button', { name: "Ball yig'ish yo'llari →" }));
    expect(router.state.location.pathname).toBe('/store');
    cleanup();
    h.handler = route({ 'GET /v1/me/balance': balance(12), 'GET /v1/me/entitlements': () => pro(false) });
    mount('/wallet');
    await screen.findByRole('button', { name: 'Sotib olish' });
    expect(screen.queryByRole('button', { name: "Ball yig'ish yo'llari →" })).toBeNull();
  });
});

describe('Ballar (/store)', () => {
  it('opens with the earn block (invite and marathon from the shared price list), no Pro tab, and the packs note', async () => {
    h.handler = route({ 'GET /v1/me/balance': balance(12) });
    mount('/store');
    expect(await screen.findByText("Ball yig'ish")).toBeTruthy();
    expect(screen.getByText("Do'stingni taklif qil: u archa yaratsa yoki archangga javob bersa, +1 ball olasan.")).toBeTruthy();
    expect(screen.getByText(/Kunlik marafon: 1-o'rin \+50 ball/)).toBeTruthy();
    expect(screen.getByText("Narxlar Telegram Stars'da")).toBeTruthy();
    expect(document.querySelector('[data-name="store.tab-pro"]')).toBeNull();
    expect(document.querySelector('[data-name="store.pro-card"]')).toBeNull();
    expect(document.querySelectorAll('[data-name="store.pack"]')).toHaveLength(5);
  });
});


describe('promo result messages', () => {
  const apply = async (code: string, reply: () => Response) => {
    h.handler = route({ 'POST /v1/me/promo': reply });
    mount('/promo');
    fireEvent.change(await screen.findByLabelText("Kodni kirit"), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: "Qo'llash" }));
  };
  it('applied: the balance after the code', async () => {
    await apply('NEWYEAR', () => json({ duplicate: false, balance: 20 }));
    expect(await screen.findByText('Ball qo\'shildi. Balans: 20')).toBeTruthy();
  });
  it('already used by this person', async () => {
    await apply('NEWYEAR', () => json({ duplicate: true, balance: 20 }));
    expect(await screen.findByText('Bu kod allaqachon ishlatilgan. Balans: 20')).toBeTruthy();
  });
  it('invalid or expired (the API answers PROMO_INVALID)', async () => {
    await apply('OLD', () => json({ error: 'PROMO_INVALID' }, 404));
    expect(await screen.findByText("Kod noto'g'ri yoki muddati o'tgan.")).toBeTruthy();
  });
});

describe('history and refund empty states', () => {
  it('an empty history keeps "Hali harakat yo\'q" and adds the explanation line', async () => {
    h.handler = route({ 'GET /v1/me/transactions': () => json({ transactions: [], nextCursor: null }) });
    mount('/transactions');
    expect(await screen.findByText("Hali harakat yo'q")).toBeTruthy();
    expect(screen.getByText("Xaridlar, ball kirim-chiqimi va qaytarishlar shu yerda ko'rinadi.")).toBeTruthy();
  });

  it('nothing refundable: the line replaces the reason field and the button', async () => {
    h.handler = route({ 'GET /v1/me/payments': () => json({ payments: [], nextCursor: null }) });
    mount('/refund');
    expect(await screen.findByText("Hozircha qaytariladigan xariding yo'q.")).toBeTruthy();
    expect(screen.queryByLabelText('Sabab (ixtiyoriy)')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yuborish' })).toBeNull();
  });
});
