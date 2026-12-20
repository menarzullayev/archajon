import { describe, expect, it } from 'vitest';
import { dressFor, friendSlots, hangingOrder, placesFor } from './tiers.ts';

describe('friends on the tree', () => {
  it('shows 15 places, then 25 once 15 are taken, then 40, and never more', () => {
    expect([0, 14, 15, 24, 25, 39, 40, 120].map(placesFor)).toEqual([15, 15, 25, 25, 40, 40, 40, 40]);
  });
  it('dresses the tree at 5, 15, 25 and 40 friends', () => {
    expect(dressFor(4)).toEqual({ garland: false, snow: false, starRays: false, full: false });
    expect(dressFor(5)).toEqual({ garland: true, snow: false, starRays: false, full: false });
    expect(dressFor(15)).toEqual({ garland: true, snow: true, starRays: false, full: false });
    expect(dressFor(25)).toEqual({ garland: true, snow: true, starRays: true, full: false });
    expect(dressFor(40)).toEqual({ garland: true, snow: true, starRays: true, full: true });
  });
  it('hangs the best guesser first, keeps the arrival order on a tie, and drops anyone past 40', () => {
    const f = [{ k: 'a', score: 6 }, { k: 'b', score: 9 }, { k: 'c', score: 6 }, { k: 'd', score: 10 }];
    expect(hangingOrder(f).map((x) => x.k)).toEqual(['d', 'b', 'a', 'c']);
    expect(hangingOrder(Array.from({ length: 45 }, (_, i) => ({ score: i % 11 })))).toHaveLength(40);
  });
});

describe('friendSlots (owner 2026-12-20: no gold lump at the top)', () => {
  it('spreads the friends over every place, best guesser first and highest', () => {
    expect(friendSlots(10, 15)).toEqual([0, 1, 3, 4, 6, 7, 9, 10, 12, 13]);
    expect(friendSlots(1, 15)).toEqual([0]);
    expect(friendSlots(15, 15)).toEqual([...Array(15).keys()]);
    expect(friendSlots(0, 15)).toEqual([]);
  });
  it('never repeats a place, stays inside the tree and reaches its lower half', () => {
    for (const cap of [15, 25, 40]) for (let m = 1; m <= cap; m++) {
      const s = friendSlots(m, cap);
      expect(new Set(s).size).toBe(m);
      expect(Math.max(...s)).toBeLessThan(cap);
      if (m >= 2) expect(Math.max(...s)).toBeGreaterThanOrEqual((cap - 1) / 2);
    }
  });
});
