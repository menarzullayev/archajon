// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as { method: string; path: string; body: unknown }[], status: 200 }));
vi.mock('../api/index.ts', async () => {
  const { createApi } = await import('../api/client.ts');
  const fetchStub = async (r: Request) => {
    h.calls.push({ method: r.method, path: new URL(r.url).pathname, body: await r.clone().json() });
    return new Response(JSON.stringify(h.status === 200 ? { ok: true } : { error: 'INTERNAL' }), { status: h.status, headers: { 'content-type': 'application/json' } });
  };
  return { api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: fetchStub as unknown as typeof fetch }) };
});

const { PROGRESS_DEBOUNCE_MS, useDraftProgress } = await import('./draft-progress.ts');

beforeEach(() => { vi.useFakeTimers(); h.calls.length = 0; h.status = 200; });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const bodies = () => h.calls.map((c) => c.body);

describe('decision 56: the Create screen reports how many questions are answered', () => {
  it('reports only the number, to PUT /v1/me/draft-progress, once the debounce has passed; several taps in a row are one call with the last number', async () => {
    const { rerender } = renderHook(({ n }) => useDraftProgress(n), { initialProps: { n: 1 } });
    rerender({ n: 2 }); rerender({ n: 3 });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS - 1);
    expect(h.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2);
    expect(h.calls).toEqual([{ method: 'PUT', path: '/v1/me/draft-progress', body: { answered: 3 } }]);
  });
  it('nothing is sent for "0, never reported" and a number the server already has is not sent again', async () => {
    const { rerender } = renderHook(({ n }) => useDraftProgress(n), { initialProps: { n: 0 } });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS * 2);
    expect(h.calls).toHaveLength(0);
    rerender({ n: 4 });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS);
    rerender({ n: 4 });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS);
    expect(bodies()).toEqual([{ answered: 4 }]);
    rerender({ n: 0 });                                  // went back to the topic list after reporting: the server learns it
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS);
    expect(bodies()).toEqual([{ answered: 4 }, { answered: 0 }]);
  });
  it('leaving the screen sends the pending number at once', async () => {
    const { rerender, unmount } = renderHook(({ n }) => useDraftProgress(n), { initialProps: { n: 5 } });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS);
    rerender({ n: 6 });
    unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(bodies()).toEqual([{ answered: 5 }, { answered: 6 }]);
  });
  it('a refused call breaks nothing: the screen goes on and the next number is sent normally', async () => {
    h.status = 500;
    const { rerender } = renderHook(({ n }) => useDraftProgress(n), { initialProps: { n: 2 } });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS);
    expect(bodies()).toEqual([{ answered: 2 }]);
    h.status = 200;
    rerender({ n: 2 });                                  // same number, no change: no new timer
    rerender({ n: 3 });
    await vi.advanceTimersByTimeAsync(PROGRESS_DEBOUNCE_MS);
    expect(bodies()).toEqual([{ answered: 2 }, { answered: 3 }]);
  });
});
