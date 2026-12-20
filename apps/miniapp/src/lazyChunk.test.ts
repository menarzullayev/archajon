import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chunkLoader, isChunkError, reloadForChunk } from './lazyChunk.ts';

const CHUNK = new TypeError('Failed to fetch dynamically imported module: https://archajon.bugvector.uz/app/assets/Board-CS9brpOO.js');

beforeEach(() => sessionStorage.clear());

describe('chunk errors (owner decision 96)', () => {
  it('recognises the browser messages for a vanished chunk, not other errors', () => {
    expect(isChunkError(CHUNK)).toBe(true);
    expect(isChunkError(new Error('error loading dynamically imported module: x'))).toBe(true);
    expect(isChunkError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new TypeError('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkError(null)).toBe(false);
  });

  it('reloads once; a second failure inside a minute does not reload again (no loop)', () => {
    const reload = vi.fn();
    expect(reloadForChunk(reload, 1_000)).toBe(true);
    expect(reloadForChunk(reload, 30_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadForChunk(reload, 120_000)).toBe(true);   // a minute later a new incident may reload again
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe('chunkLoader', () => {
  it('a vanished chunk reloads the page and keeps the screen loading (never rejects)', async () => {
    const reload = vi.fn();
    const load = chunkLoader(() => Promise.reject(CHUNK), reload, 1_000);
    const pending = load();
    let settled = false;
    void pending.then(() => { settled = true; }, () => { settled = true; });
    await new Promise((r) => setTimeout(r, 0));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
  });

  it('when the reload already happened, the error goes on to the route error page', async () => {
    const reload = vi.fn();
    const load = chunkLoader(() => Promise.reject(CHUNK), reload, 1_000);
    void load().catch(() => {});                              // first failure: reload
    await expect(chunkLoader(() => Promise.reject(CHUNK), reload, 2_000)()).rejects.toBe(CHUNK);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('other errors are passed through untouched and load fine when nothing is wrong', async () => {
    const reload = vi.fn();
    const boom = new TypeError('boom');
    await expect(chunkLoader(() => Promise.reject(boom), reload, 1_000)()).rejects.toBe(boom);
    expect(reload).not.toHaveBeenCalled();
    await expect(chunkLoader(() => Promise.resolve({ ok: 1 }), reload)()).resolves.toEqual({ ok: 1 });
  });
});
