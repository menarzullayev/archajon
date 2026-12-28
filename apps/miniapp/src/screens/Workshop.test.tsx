// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOOKS, LOOK_CATEGORIES, LOOK_DEFAULTS, lookCatalogPrice, lookItemId, ownsLook } from '@archajon/shared/looks';
import { ToastProvider } from '../ui/Toast.tsx';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response>, pay: vi.fn() }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));
vi.mock('../flows/share.ts', async (orig) => ({ ...(await orig<typeof import('../flows/share.ts')>()), payInvoice: h.pay }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Workshop } = await import('./Workshop.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const calls: { method: string; path: string; body: unknown }[] = [];
const state = { owned: new Set<string>(), pro: false, pointsFail: false, friends: 0, look: { ...LOOK_DEFAULTS } };

const items = () => LOOK_CATEGORIES.flatMap((category) => LOOKS[category].map((i) => {
  const price = lookCatalogPrice(i.tier);
  return { category, id: i.id, itemId: lookItemId(category, i.id), tier: i.tier, stars: price.stars, points: price.points, owned: ownsLook([...state.owned], state.pro, category, i.id, state.friends), friends: i.friends ?? null };
}));

function serve() {
  h.handler = async (req) => {
    const path = new URL(req.url).pathname;
    const body = req.method === 'GET' ? null : await req.clone().json();
    calls.push({ method: req.method, path, body });
    if (req.method === 'GET' && path === '/v1/looks') return json({ items: items(), look: state.look, pro: state.pro, friends: state.friends });
    if (req.method === 'PUT' && path === '/v1/me/look') {
      state.look = { ...state.look, ...(body as object) };
      return json({ look: state.look });
    }
    if (req.method === 'POST' && path === '/v1/looks/invoice') {
      state.owned.add((body as { item: string }).item);
      return json({ invoiceId: 'inv1', link: 'https://t.me/invoice/1', stars: 50, expiresAt: '2026-12-21T00:00:00Z' }, 201);
    }
    if (req.method === 'POST' && path === '/v1/looks/buy-with-points') {
      if (state.pointsFail) return json({ error: 'INSUFFICIENT_POINTS' }, 409);
      state.owned.add((body as { item: string }).item);
      return json({ charged: 12, balance: 3, duplicate: false });
    }
    return json({ error: 'NOT_FOUND' }, 404);
  };
}

function mount() {
  const router = createMemoryRouter([
    { path: '/workshop', element: <Workshop /> },
    { path: '/wallet', element: <p>wallet-screen</p> },
    { path: '/home', element: <p>home-screen</p> },
  ], { initialEntries: ['/workshop'] });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></I18nProvider></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  calls.length = 0;
  state.owned = new Set();
  state.pro = false;
  state.friends = 0;
  state.pointsFail = false;
  state.look = { ...LOOK_DEFAULTS };
  h.pay.mockReset();
  h.pay.mockResolvedValue('paid');
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  serve();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.documentElement.removeAttribute('data-look-theme'); });

describe('Archa ustaxonasi (tree workshop)', () => {
  it('renders the four tabs and theme cards with free, owned and price badges', async () => {
    state.owned = new Set(['look_star_beacon']);
    mount();
    await screen.findByTestId('workshop-preview');
    for (const name of ['Mavzu', 'Osmon', 'Yulduz', 'Ikonkalar']) expect(screen.getByRole('tab', { name })).toBeTruthy();
    expect(screen.getByTestId('look-badge-theme-night').textContent).toContain('Bepul');
    expect(screen.getByTestId('look-badge-theme-aurora').textContent).toContain('⭐25 yoki 6 ball');
    expect(within(screen.getByTestId('look-theme-aurora')).getByTestId('look-lock')).toBeTruthy();
    expect(screen.getByTestId('look-badge-theme-clay').textContent).toContain('Noyob: ⭐50 yoki 12 ball');
    expect(screen.getByTestId('look-badge-theme-light').textContent).toContain('⭐25 yoki 6 ball');
    expect(screen.getByTestId('look-bundle').textContent).toContain('Hammasi: ⭐149 yoki 36 ball');
  });

  it('idea 50: the level skies are earned by friends: locked ones say how many friends are left and offer sharing, not buying', async () => {
    state.friends = 4;
    mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Osmon' }));
    expect(screen.getByTestId('look-badge-sky-silver').textContent).toContain('Senda bor');
    expect(screen.getByTestId('look-badge-sky-gold').textContent).toContain("Yana 6 do'st");
    expect(screen.getByTestId('look-badge-sky-diamond').textContent).toContain("Yana 21 do'st");
    expect(within(screen.getByTestId('look-sky-gold')).getByTestId('look-lock')).toBeTruthy();
    fireEvent.click(screen.getByTestId('look-sky-gold'));
    expect(screen.getByTestId('look-friends-hint').textContent).toBe("Archangni yana 6 do'st topsa, bu fon bepul ochiladi.");
    expect(screen.queryByTestId('look-buy-stars')).toBeNull();
    expect(screen.queryByTestId('look-buy-points')).toBeNull();
    fireEvent.click(screen.getByTestId('look-sky-silver'));
    fireEvent.click(await screen.findByTestId('look-apply'));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ sky: 'silver' }));
  });

  it('idea 50: look_all ("everything") opens the friends skies too, and the bundle row goes away', async () => {
    state.owned = new Set(['look_all']);
    mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Osmon' }));
    expect(screen.getByTestId('look-badge-sky-diamond').textContent).toContain('Senda bor');
    expect(screen.queryByTestId('look-bundle')).toBeNull();
  });

  it('tapping a card tries it on in the live preview without sending a request', async () => {
    mount();
    await screen.findByTestId('workshop-preview');
    const preview = screen.getByTestId('workshop-preview');
    expect(preview.getAttribute('data-preview-star')).toBe('particles');
    fireEvent.click(screen.getByRole('tab', { name: 'Yulduz' }));
    fireEvent.click(screen.getByTestId('look-star-crystal'));
    expect(preview.getAttribute('data-preview-star')).toBe('crystal');
    expect(screen.getByTestId('look-star-crystal').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('look-buy-stars').textContent).toContain('⭐ 50 bilan olish');
    expect(screen.getByTestId('look-buy-points').textContent).toContain('🪙 12 ball bilan');
    fireEvent.click(screen.getByRole('tab', { name: 'Mavzu' }));
    fireEvent.click(screen.getByTestId('look-theme-clay'));
    expect(preview.getAttribute('data-preview-theme')).toBe('clay');
    expect(document.documentElement.dataset.lookTheme).toBe('clay');
    fireEvent.click(screen.getByRole('tab', { name: 'Osmon' }));
    fireEvent.click(screen.getByTestId('look-sky-moon'));
    expect(preview.getAttribute('data-preview-sky')).toBe('moon');
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('an owned look says "Senda bor" and Qo\'llash PUTs /v1/me/look', async () => {
    state.owned = new Set(['look_star_beacon']);
    mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Yulduz' }));
    expect(screen.getByTestId('look-badge-star-beacon').textContent).toContain('Senda bor');
    expect(within(screen.getByTestId('look-star-beacon')).queryByTestId('look-lock')).toBeNull();
    fireEvent.click(screen.getByTestId('look-star-beacon'));
    fireEvent.click(await screen.findByTestId('look-apply'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/v1/me/look')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ theme: 'night', sky: 'aurora', star: 'beacon', icons: 'duotone' });
    await screen.findByText("Ko'rinish qo'llandi");
  });

  it('an unowned look buys with Stars through the invoice link, refetches /v1/looks and applies', async () => {
    mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Yulduz' }));
    fireEvent.click(screen.getByTestId('look-star-crystal'));
    fireEvent.click(screen.getByTestId('look-buy-stars'));
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/looks/invoice')).toBe(true));
    expect(calls.find((c) => c.path === '/v1/looks/invoice')!.body).toEqual({ item: 'look_star_crystal' });
    await waitFor(() => expect(h.pay).toHaveBeenCalledWith('https://t.me/invoice/1'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ star: 'crystal' });
    await screen.findByText("Ko'rinish qo'llandi");
  });

  it('buy with points posts the item, refetches and applies', async () => {
    mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Yulduz' }));
    fireEvent.click(screen.getByTestId('look-star-crystal'));
    fireEvent.click(screen.getByTestId('look-buy-points'));
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/looks/buy-with-points')).toBe(true));
    expect(calls.find((c) => c.path === '/v1/looks/buy-with-points')!.body).toEqual({ item: 'look_star_crystal' });
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toMatchObject({ star: 'crystal' });
    await screen.findByText("Ko'rinish qo'llandi");
  });

  it('409 INSUFFICIENT_POINTS shows the insufficient-points sheet and routes to the wallet', async () => {
    state.pointsFail = true;
    const router = mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Yulduz' }));
    fireEvent.click(screen.getByTestId('look-star-crystal'));
    fireEvent.click(screen.getByTestId('look-buy-points'));
    const dialog = await screen.findByRole('dialog', { name: 'Ballaring yetarli emas.' });
    expect(within(dialog).getAllByText('Ballaring yetarli emas.').length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hamyon' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/wallet'));
  });

  it('Pro shows "Pro: hammasi ochiq", no bundle and no locks; paid looks say Senda bor', async () => {
    state.pro = true;
    mount();
    await screen.findByTestId('workshop-preview');
    expect(screen.getByTestId('look-pro-banner').textContent).toContain('Pro: hammasi ochiq');
    expect(screen.queryByTestId('look-bundle')).toBeNull();
    expect(screen.getByTestId('look-badge-theme-clay').textContent).toContain('Senda bor');
    expect(screen.queryByTestId('look-lock')).toBeNull();
  });
});

describe('Archa ustaxonasi: decision 95 layout', () => {
  it('has no in-page back arrow (Telegram BackButton only) and the title stays', async () => {
    mount();
    await screen.findByTestId('workshop-preview');
    expect(screen.queryByTestId('workshop-back')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Archa ustaxonasi' })).toBeTruthy();
  });

  it('labels the sample tree as "Namuna" for a person without a tree', async () => {
    mount();
    await screen.findByTestId('workshop-preview');
    await waitFor(() => expect(screen.getByTestId('workshop-sample').textContent).toContain('Namuna'));
    expect(screen.getByTestId('workshop-sample').textContent).toContain("Haqiqiy archangda do'stlaringning ismlari ko'rinadi.");
  });

  it('shows no sample label once the person has a tree', async () => {
    const base = h.handler;
    h.handler = async (req) => { const path = new URL(req.url).pathname; if (path === '/v1/trees/me') { calls.push({ method: 'GET', path, body: null }); return json({ id: 't1', title: 'Mening archam', guessCount: 2, level: 'plain', ownerName: 'Anvar', ornaments: [{ displayName: 'Dilnoza', score: 9, slot: 0 }, { displayName: 'Jasur', score: 7, slot: 1 }] }); } return base(req); };
    mount();
    await screen.findByTestId('workshop-preview');
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/trees/me')).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId('workshop-sample')).toBeNull();
    // idea 14: the preview is the person's own tree: two friends (D, J), not the four sample ones, and a note that they stay
    expect((await screen.findByTestId('workshop-own')).textContent).toBe("Dizayn o'zgaradi, do'stlaring joyida qoladi.");
    expect([...document.querySelectorAll('[data-testid="tree"] svg text')].map((e) => e.textContent)).toEqual(['D', 'J']);
  });

  it('an icon-style card shows four real icons, not one repeated glyph', async () => {
    mount();
    await screen.findByTestId('workshop-preview');
    fireEvent.click(screen.getByRole('tab', { name: 'Ikonkalar' }));
    const card = screen.getByTestId('look-icons-duotone');
    expect(card.querySelectorAll('svg').length).toBeGreaterThanOrEqual(4);
  });
});
