// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { I18nProvider } from '../i18n/index.tsx';
import { Splash } from './Splash.tsx';

const bootState = vi.hoisted(() => {
  let status: 'pending' | 'ready' = 'pending';
  const listeners = new Set<() => void>();
  return {
    get: () => status,
    set: (next: 'pending' | 'ready') => { status = next; for (const l of listeners) l(); },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
});
vi.mock('../boot.tsx', async () => {
  const { useSyncExternalStore } = await import('react');
  return { useBoot: () => ({ boot: { status: useSyncExternalStore(bootState.subscribe, bootState.get) }, retry: () => {}, launch: { startParam: null } }) };
});

const loader = vi.hoisted(() => ({
  calls: [] as number[],
  plays: [] as { opts: { mode: 'full' | 'short'; reducedMotion: boolean } }[],
  disposeCalls: 0,
  resolveDone: null as (() => void) | null,
}));
vi.mock('./splash/load.ts', () => ({
  loadConcept: async (n: number) => {
    loader.calls.push(n);
    return {
      play: (_host: HTMLElement, opts: { mode: 'full' | 'short'; reducedMotion: boolean }) => {
        loader.plays.push({ opts });
        return {
          done: new Promise<void>((res) => { loader.resolveDone = res; }),
          dispose: () => { loader.disposeCalls += 1; },
        };
      },
    };
  },
}));

const film = vi.hoisted(() => ({ done: null as (() => void) | null }));
vi.mock('./splash/Opening.tsx', () => ({ Opening: ({ onDone }: { onDone: () => void }) => { film.done = onDone; return <p>film</p>; } }));

const reducedMotion = (on: boolean) => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: on && q.includes('prefers-reduced-motion'), media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }));
};

function mount() {
  const router = createMemoryRouter([
    { path: '/', element: <Splash /> }, { path: '/home', element: <p>home</p> },
  ], { initialEntries: ['/'] });
  const view = render(<I18nProvider><RouterProvider router={router} /></I18nProvider>);
  return { router, view };
}

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

beforeEach(() => {
  loader.calls.length = 0;
  loader.plays.length = 0;
  loader.disposeCalls = 0;
  loader.resolveDone = null;
  bootState.set('pending');
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  localStorage.setItem('archajon.opening.seen', '1'); // the first film has its own tests below
  reducedMotion(false);
  delete (window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__;
  window.history.replaceState({}, '', '/');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Splash (owner decision 45)', () => {
  it('loads the chosen concept module lazily, in full mode on the first launch, and keeps the a11y status', async () => {
    const { router } = mount();
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-label')).toBe('Yuklanmoqda…');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.querySelector('svg')).toBeTruthy(); // static SplashIcon while the chunk loads
    await waitFor(() => expect(loader.plays).toHaveLength(1));
    expect(loader.calls).toHaveLength(1);
    expect(loader.calls[0]).toBeGreaterThanOrEqual(1);
    expect(loader.calls[0]).toBeLessThanOrEqual(10);
    expect(loader.plays).toHaveLength(1);
    expect(loader.plays[0]!.opts).toEqual({ mode: 'full', reducedMotion: false });
    expect(localStorage.getItem('archajon.splash.last')).toBe(String(loader.calls[0]));
    expect(router.state.location.pathname).toBe('/');
  });

  it('uses short mode on a returning launch and never repeats the stored concept', async () => {
    localStorage.setItem('archajon.splash.last', '5');
    mount();
    await waitFor(() => expect(loader.plays).toHaveLength(1));
    expect(loader.calls).toHaveLength(1);
    expect(loader.calls[0]).not.toBe(5);
    expect(loader.plays[0]!.opts.mode).toBe('short');
    expect(localStorage.getItem('archajon.splash.last')).toBe(String(loader.calls[0]));
  });

  it('honours the test-only ?splash=N query param in dev', async () => {
    window.history.replaceState({}, '', '/?splash=7');
    mount();
    await waitFor(() => expect(loader.calls).toEqual([7]));
    expect(loader.plays[0]!.opts.mode).toBe('full');
  });

  it('navigates when both boot and the animation are done, and disposes the animation on unmount', async () => {
    const { router } = mount();
    await waitFor(() => expect(loader.plays).toHaveLength(1));
    act(() => { bootState.set('ready'); });
    expect(router.state.location.pathname).toBe('/'); // boot done, animation still playing
    act(() => { loader.resolveDone?.(); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
    // the router's pathname changes before React unmounts Splash, and the unmount cleanup (dispose) runs later still: wait for it
    await waitFor(() => expect(loader.disposeCalls).toBe(1));
  });

  it('a tap anywhere skips the rest of the animation once boot is done (and disposes it)', async () => {
    const { router } = mount();
    await flush();
    act(() => { bootState.set('ready'); });
    expect(router.state.location.pathname).toBe('/');
    fireEvent.click(screen.getByRole('status'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
    await waitFor(() => expect(loader.disposeCalls).toBe(1));
  });

  it('a tap while boot is still pending navigates as soon as boot finishes', async () => {
    const { router } = mount();
    await flush();
    fireEvent.click(screen.getByRole('status'));
    expect(router.state.location.pathname).toBe('/');
    act(() => { bootState.set('ready'); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
  });

  it('always navigates at the hard cap after boot finishes: 3.2 s full', async () => {
    vi.useFakeTimers();
    const { router } = mount();
    await flush();
    act(() => { bootState.set('ready'); });
    act(() => { vi.advanceTimersByTime(3199); });
    expect(router.state.location.pathname).toBe('/');
    act(() => { vi.advanceTimersByTime(1); });
    await flush();
    expect(router.state.location.pathname).toBe('/home');
    expect(loader.disposeCalls).toBe(1);
  });

  it('always navigates at the hard cap after boot finishes: 1.2 s short', async () => {
    localStorage.setItem('archajon.splash.last', '3');
    vi.useFakeTimers();
    const { router } = mount();
    await flush();
    act(() => { bootState.set('ready'); });
    act(() => { vi.advanceTimersByTime(1199); });
    expect(router.state.location.pathname).toBe('/');
    act(() => { vi.advanceTimersByTime(1); });
    await flush();
    expect(router.state.location.pathname).toBe('/home');
  });

  it('shows the "Yuklanmoqda…" line only after 1.2 s of pending boot', () => {
    vi.useFakeTimers();
    mount();
    expect(screen.queryByText('Yuklanmoqda…')).toBeNull();
    act(() => { vi.advanceTimersByTime(1199); });
    expect(screen.queryByText('Yuklanmoqda…')).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByText('Yuklanmoqda…')).toBeTruthy();
  });

  it('with prefers-reduced-motion no concept is loaded and /home opens as soon as boot is done', async () => {
    reducedMotion(true);
    const { router } = mount();
    expect(loader.calls).toHaveLength(0);
    expect(screen.getByRole('status').querySelector('svg')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
    act(() => { bootState.set('ready'); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
    expect(loader.calls).toHaveLength(0);
    expect(loader.plays).toHaveLength(0);
  });

  it('with the e2e flag and no ?splash=N no concept is loaded and /home opens as soon as boot is done', async () => {
    (window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__ = true;
    const { router } = mount();
    expect(loader.calls).toHaveLength(0);
    act(() => { bootState.set('ready'); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
    expect(loader.calls).toHaveLength(0);
    expect(loader.plays).toHaveLength(0);
  });

  it('with the e2e flag and ?splash=3 the forced concept still plays with motion', async () => {
    (window as typeof window & { __ARCHAJON_E2E__?: boolean }).__ARCHAJON_E2E__ = true;
    window.history.replaceState({}, '', '/?splash=3');
    const { router } = mount();
    await waitFor(() => expect(loader.plays).toHaveLength(1));
    expect(loader.calls).toEqual([3]);
    expect(loader.plays).toHaveLength(1);
    act(() => { bootState.set('ready'); });
    expect(router.state.location.pathname).toBe('/');
    act(() => { loader.resolveDone?.(); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
  });
});

describe('the first opening (idea 5)', () => {
  it.each([false, true])('plays the film instead of a concept (reduced motion %s), then opens /home once boot is done; the next opening is a normal one', async (reduced) => {
    localStorage.removeItem('archajon.opening.seen');
    reducedMotion(reduced);
    const { router } = mount();
    await screen.findByText('film');
    expect(loader.calls).toHaveLength(0);
    act(() => { bootState.set('ready'); });
    expect(router.state.location.pathname).toBe('/');
    act(() => { film.done?.(); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/home'));
    expect(localStorage.getItem('archajon.opening.seen')).toBe('1');
    cleanup();
    reducedMotion(false);
    mount();
    await waitFor(() => expect(loader.plays).toHaveLength(1));
    expect(loader.plays[0]!.opts.mode).toBe('short');
    expect(screen.queryByText('film')).toBeNull();
  });
});
