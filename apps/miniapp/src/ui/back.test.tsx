// @vitest-environment jsdom
// decision 88: every inner screen binds the Telegram BackButton to its parent; the splash and the five tabs bind none.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTE_SAMPLES, backTarget } from '../routes.ts';

const h = vi.hoisted(() => ({ bind: vi.fn((_: unknown) => () => {}) }));
vi.mock('../telegram/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../telegram/index.ts')>()),
  bindBackButton: h.bind,
  nativeBackAvailable: () => false,
  applyFullscreen: () => {},
}));
vi.mock('../boot.tsx', () => ({ useBoot: () => ({ boot: { status: 'ready' }, retry: () => {}, launch: { startParam: null } }) }));
vi.mock('../api/hooks.ts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/hooks.ts')>()), useGate: () => ({ open: true }) }));

const { I18nProvider } = await import('../i18n/index.tsx');
const { Shell } = await import('./Shell.tsx');
const { TAB_ROUTES } = await import('./Nav.tsx');

function mountAt(path: string) {
  const router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <p>screen</p> }] }], { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient()}><I18nProvider><RouterProvider router={router} /></I18nProvider></QueryClientProvider>);
}

beforeEach(() => { localStorage.setItem('archajon.lang', 'uz'); h.bind.mockClear(); });

describe('the Telegram BackButton on every registered route', () => {
  it.each(ROUTE_SAMPLES.filter((p) => p !== '/' && !TAB_ROUTES.includes(p)))('inner screen %s shows Back and goes to its parent', async (path) => {
    mountAt(path);
    await waitFor(() => expect(h.bind).toHaveBeenCalled());
    const last = h.bind.mock.calls.at(-1)![0];
    expect(typeof last).toBe('function');
    expect(backTarget(path)).not.toBeNull();
  });

  it.each([...TAB_ROUTES, '/'])('root %s shows no Back (Close only)', async (path) => {
    mountAt(path);
    await waitFor(() => expect(h.bind).toHaveBeenCalled());
    expect(h.bind.mock.calls.at(-1)![0]).toBeNull();
  });

  it('every inner route has a parent that is itself a registered route', () => {
    for (const p of ROUTE_SAMPLES.filter((x) => x !== '/')) {
      const target = backTarget(p);
      if (TAB_ROUTES.includes(p)) { expect(target).toBeNull(); continue; }
      expect(target, p).not.toBeNull();
      expect(ROUTE_SAMPLES).toContain(target);
    }
  });

  it('the parents of the known screens', () => {
    expect(backTarget('/blocked')).toBe('/profile');
    expect(backTarget('/about')).toBe('/profile');
    expect(backTarget('/promo')).toBe('/wallet');
    expect(backTarget('/ai/job/1')).toBe('/ai');
    expect(backTarget('/letters/1')).toBe('/letters');
  });
});
