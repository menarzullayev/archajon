import { describe, expect, it, vi } from 'vitest';
import { countLabel, counterLabel, createCachedValue, leaderId, roundDownCount } from '../src/social-proof.js';

describe('rounding', () => {
  it('rounds down to 10s below 1000 and to 100s from 1000', () => {
    expect([0, 9, 10, 19, 137, 999].map(roundDownCount)).toEqual([0, 0, 10, 10, 130, 990]);
    expect([1000, 1199, 1234, 9999].map(roundDownCount)).toEqual([1000, 1100, 1200, 9900]);
  });
});

describe('per-option count', () => {
  it('is hidden below 10 and shown as "N+" from 10', () => {
    expect(countLabel(0)).toBeNull();
    expect(countLabel(9)).toBeNull();
    expect(countLabel(10)).toBe('10+');
    expect(countLabel(120)).toBe('120+');
    expect(countLabel(1234)).toBe('1200+');
  });
  it('treats NaN as hidden', () => {
    expect(countLabel(Number.NaN)).toBeNull();
  });
});

describe('ribbon: the leader must lead clearly', () => {
  it('marks the leader at 1.3x the next option', () => {
    expect(leaderId({ a: 13, b: 10, c: 2 })).toBe('a');
    expect(leaderId({ a: 130, b: 100 })).toBe('a');
  });
  it('no ribbon below 1.3x, on a tie, or below the count threshold', () => {
    expect(leaderId({ a: 12, b: 10 })).toBeNull();   // 12 < 13
    expect(leaderId({ a: 20, b: 20 })).toBeNull();   // tie
    expect(leaderId({ a: 9, b: 1 })).toBeNull();     // leader under 10
    expect(leaderId({})).toBeNull();
  });
  it('a lone option with 10 or more choices leads', () => {
    expect(leaderId({ a: 10 })).toBe('a');
  });
});

describe('live counter', () => {
  it('rounds down to 10s and stays hidden under 10', () => {
    expect(counterLabel(9)).toBeNull();
    expect(counterLabel(10)).toBe('10');
    expect(counterLabel(237)).toBe('230');
    expect(counterLabel(-5)).toBeNull();
  });
});

describe('cache', () => {
  it('reuses a value within the TTL and reloads after it', async () => {
    let t = 0; let n = 0;
    const cache = createCachedValue(async () => ++n, 1000, () => t);
    expect(await cache.get()).toBe(1);
    t = 999; expect(await cache.get()).toBe(1);
    t = 1000; expect(await cache.get()).toBe(2);
  });
  it('shares one load between overlapping calls', async () => {
    const load = vi.fn(async () => 'x');
    const cache = createCachedValue(load, 1000, () => 0);
    await Promise.all([cache.get(), cache.get(), cache.get()]);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('a failed load is not cached', async () => {
    let fail = true;
    const cache = createCachedValue(async () => { if (fail) throw new Error('db'); return 'ok'; }, 1000, () => 0);
    await expect(cache.get()).rejects.toThrow('db');
    fail = false;
    expect(await cache.get()).toBe('ok');
  });
});
