// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Response | Promise<Response> }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: ((r: Request) => Promise.resolve(h.handler(r))) as unknown as typeof fetch }) };
});

const { I18nProvider } = await import('../i18n/index.tsx');
const { BoardGlobe, globeMode } = await import('./BoardGlobe.tsx');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const PLACES = {
  places: [{ region: 'samarqand', trees: 42, score: 130 }, { region: 'toshkent_sh', trees: 120, score: 400 }, { region: 'buxoro', trees: 3, score: 5 }],
  me: { region: 'samarqand' },
};

function mount(onPick = vi.fn()) {
  h.handler = async (req) => (new URL(req.url).pathname === '/v1/leaderboard/places' ? json(PLACES) : json({ error: 'NOT_FOUND' }, 404));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><I18nProvider><BoardGlobe onPick={onPick} /></I18nProvider></QueryClientProvider>);
  return onPick;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('archajon.lang', 'uz');
  // jsdom has no WebGL: say so quietly (the list is the answer either way)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  // reduced motion: the list, no WebGL needed
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('night globe: the mode', () => {
  it('the 3D globe needs WebGL and no reduced motion; otherwise the list (fallback)', () => {
    expect(globeMode({ webgl: true, reduced: false })).toBe('globe');
    expect(globeMode({ webgl: false, reduced: false })).toBe('list');
    expect(globeMode({ webgl: true, reduced: true })).toBe('list');
    expect(globeMode({ webgl: false, reduced: true })).toBe('list');
  });
});

describe('night globe: the list fallback', () => {
  it('lists the regions with trees, most trees first, and marks the viewer\'s own region', async () => {
    mount();
    const list = await screen.findByTestId('globe-list');
    const names = within(list).getAllByRole('button').map((b) => b.textContent ?? '');
    expect(names).toHaveLength(3);
    expect(names[0]).toContain('120');   // toshkent_sh first
    expect(names[1]).toContain('42');
    expect(names[2]).toContain('3');
    expect(screen.getAllByText('Siz shu yerdasiz')).toHaveLength(1);
    expect(within(list).getByText('Siz shu yerdasiz').closest('button')!.textContent).toContain('42');
  });

  it('writes "Siz shu yerdasiz" as its own chip, never glued to the city name', async () => {
    mount();
    const list = await screen.findByTestId('globe-list');
    const chip = within(list).getByText('Siz shu yerdasiz');
    const name = chip.previousElementSibling as HTMLElement;
    expect(name.textContent).not.toContain('Siz shu yerdasiz');
    expect(name.textContent!.length).toBeGreaterThan(3);
    expect(chip.parentElement!.className).toContain('gap-2');
    expect(chip.className).toContain('glass-chip');
  });

  it('numbers the rows 1, 2, 3 and gives each a bar relative to the biggest region', async () => {
    mount();
    const list = await screen.findByTestId('globe-list');
    const rows = within(list).getAllByRole('button');
    expect(rows.map((b) => b.querySelector('span')!.textContent)).toEqual(['1', '2', '3']);
    const widths = rows.map((b) => parseFloat((b.querySelector('span[aria-hidden] > span') as HTMLElement).style.width));
    expect(widths[0]).toBe(100);
    expect(widths[1]).toBeGreaterThan(widths[2]!);
    expect(widths[2]).toBeGreaterThanOrEqual(5);
  });

  it('a tap opens the card of that region; its button hands the region to the ranking', async () => {
    const onPick = mount();
    const list = await screen.findByTestId('globe-list');
    fireEvent.click(within(list).getAllByRole('button')[0]!);
    const card = screen.getByTestId('globe-card');
    expect(card.textContent).toContain('120');
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole('button', { name: 'Reytingni ko\'rish' }));
    expect(onPick).toHaveBeenCalledWith('toshkent_sh');
  });
});
