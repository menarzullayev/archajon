import { describe, expect, it } from 'vitest';
import { noteSeenTier, readSeenTier, seenTierKey } from './celebration.ts';
import { tierFor, tierToCelebrate } from './tiers.ts';

const mem = () => {
  const map = new Map<string, string>();
  return { get: (k: string) => map.get(k) ?? null, set: (k: string, v: string) => { map.set(k, v); }, map };
};

describe('tier moment detection (owner decision 33)', () => {
  it('tierFor returns the highest decoration tier reached', () => {
    expect([0, 4, 5, 14, 15, 24, 25, 39, 40, 99].map(tierFor)).toEqual([0, 0, 5, 5, 15, 15, 25, 25, 40, 40]);
  });
  it('a first ever visit is already seen: no moment for the tier the tree already has', () => {
    expect(tierToCelebrate(null, 7)).toBeNull();
    expect(tierToCelebrate(null, 41)).toBeNull();
    expect(tierToCelebrate(undefined, 15)).toBeNull();
  });
  it('celebrates the newly crossed tier (the highest one when several were crossed at once)', () => {
    expect(tierToCelebrate(0, 4)).toBeNull();
    expect(tierToCelebrate(0, 5)).toBe(5);
    expect(tierToCelebrate(5, 14)).toBeNull();
    expect(tierToCelebrate(5, 16)).toBe(15);
    expect(tierToCelebrate(5, 41)).toBe(40);
    expect(tierToCelebrate(15, 25)).toBe(25);
    expect(tierToCelebrate(25, 40)).toBe(40);
  });
  it('never repeats a tier already seen, also after the count went down and back up (a deleted guess)', () => {
    expect(tierToCelebrate(15, 15)).toBeNull();
    expect(tierToCelebrate(15, 14)).toBeNull();
    expect(tierToCelebrate(15, 16)).toBeNull();
    expect(tierToCelebrate(40, 12)).toBeNull();
  });
  it('stores the seen tier per tree: first visit records it silently, a later crossing plays once and survives reloads', () => {
    const s = mem();
    expect(noteSeenTier('tree-a', 7, s)).toBeNull();
    expect(readSeenTier('tree-a', s)).toBe(5);
    expect(s.map.get(seenTierKey('tree-a'))).toBe('5');
    // another tree is independent
    expect(noteSeenTier('tree-b', 16, s)).toBeNull();
    expect(readSeenTier('tree-b', s)).toBe(15);
    // tree-a crosses 15
    expect(noteSeenTier('tree-a', 16, s)).toBe(15);
    expect(readSeenTier('tree-a', s)).toBe(15);
    // reload: same data, no moment
    expect(noteSeenTier('tree-a', 16, s)).toBeNull();
    // a deleted guess drops the count to 12; the seen tier stays 15
    expect(noteSeenTier('tree-a', 12, s)).toBeNull();
    expect(readSeenTier('tree-a', s)).toBe(15);
    // back to 16: 15 was already celebrated, no moment again
    expect(noteSeenTier('tree-a', 16, s)).toBeNull();
    // next tier plays
    expect(noteSeenTier('tree-a', 26, s)).toBe(25);
    expect(readSeenTier('tree-a', s)).toBe(25);
  });
  it('a first visit with 40+ friends records 40 and never celebrates the earlier tiers', () => {
    const s = mem();
    expect(noteSeenTier('big', 42, s)).toBeNull();
    expect(readSeenTier('big', s)).toBe(40);
    expect(noteSeenTier('big', 45, s)).toBeNull();
  });
});
