import { describe, expect, it } from 'vitest';
import {
  SPLASH_LAST_KEY, chooseSplash, isFirstLaunch, pickSplash, readForcedSplash, readLastSplash, splashMode, writeLastSplash,
} from './select.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function memStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

describe('splash selection (decision 45)', () => {
  it('picks 1..10 and never repeats the previous concept over many seeded draws', () => {
    const rnd = mulberry32(20261220);
    let last = pickSplash(null, rnd);
    expect(last).toBeGreaterThanOrEqual(1);
    expect(last).toBeLessThanOrEqual(10);
    const seen = new Set<number>([last]);
    for (let i = 0; i < 10_000; i++) {
      const next = pickSplash(last, rnd);
      expect(Number.isInteger(next)).toBe(true);
      expect(next).toBeGreaterThanOrEqual(1);
      expect(next).toBeLessThanOrEqual(10);
      expect(next).not.toBe(last);
      last = next;
      seen.add(last);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('is uniform-ish over many seeded draws, both for a free draw and with a forbidden previous concept', () => {
    const rnd = mulberry32(424242);
    const free = Array<number>(11).fill(0);
    for (let i = 0; i < 20_000; i++) free[pickSplash(null, rnd)]! += 1;
    for (let n = 1; n <= 10; n++) expect(Math.abs(free[n]! - 2000)).toBeLessThan(220);

    const withLast = Array<number>(11).fill(0);
    for (let i = 0; i < 18_000; i++) withLast[pickSplash(5, rnd)]! += 1;
    expect(withLast[5]).toBe(0);
    for (let n = 1; n <= 10; n++) if (n !== 5) expect(Math.abs(withLast[n]! - 2000)).toBeLessThan(240);
  });

  it('maps the extreme random values to the edges without ever returning the previous concept', () => {
    expect(pickSplash(null, () => 0)).toBe(1);
    expect(pickSplash(null, () => 0.9999999)).toBe(10);
    expect(pickSplash(1, () => 0)).toBe(2);
    expect(pickSplash(10, () => 0.9999999)).toBe(9);
    expect(pickSplash(7, () => 0.5)).not.toBe(7);
    expect(pickSplash(99 as unknown as number, () => 0.5)).toBeGreaterThanOrEqual(1);
  });

  it('detects the first ever launch from localStorage and stores the last concept', () => {
    const s = memStorage();
    expect(readLastSplash(s)).toBeNull();
    expect(isFirstLaunch(null)).toBe(true);
    expect(splashMode(null)).toBe('full');
    writeLastSplash(7, s);
    expect(s.map.get(SPLASH_LAST_KEY)).toBe('7');
    expect(readLastSplash(s)).toBe(7);
    expect(isFirstLaunch(7)).toBe(false);
    expect(splashMode(7)).toBe('short');
    for (const bad of ['0', '11', 'abc', '']) {
      expect(readLastSplash(memStorage({ [SPLASH_LAST_KEY]: bad }))).toBeNull();
    }
    expect(readLastSplash({ getItem: () => { throw new Error('denied'); } })).toBeNull();
    expect(() => writeLastSplash(3, { setItem: () => { throw new Error('denied'); } })).not.toThrow();
  });

  it('chooseSplash combines last launch, mode and the forced test concept', () => {
    const rnd = mulberry32(7);
    expect(chooseSplash(null, null, rnd).mode).toBe('full');
    const second = chooseSplash(4, null, rnd);
    expect(second.mode).toBe('short');
    expect(second.concept).not.toBe(4);
    expect(chooseSplash(4, 9, rnd)).toEqual({ concept: 9, mode: 'short' });
    expect(chooseSplash(null, 2, rnd)).toEqual({ concept: 2, mode: 'full' });
    expect(chooseSplash(4, 99, rnd).concept).not.toBe(4); // invalid forced value is ignored
  });

  it('reads ?splash=N only in dev or when the e2e flag is set', () => {
    expect(readForcedSplash('?splash=3', false, false)).toBeNull();
    expect(readForcedSplash('?splash=3', true, false)).toBe(3);
    expect(readForcedSplash('?splash=3', false, true)).toBe(3);
    expect(readForcedSplash('?foo=1&splash=10', false, true)).toBe(10);
    for (const bad of ['', '?splash=0', '?splash=11', '?splash=abc', '?splash=3.5', '?splash=']) {
      expect(readForcedSplash(bad, true, true)).toBeNull();
    }
  });
});
