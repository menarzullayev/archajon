import { describe, expect, it } from 'vitest';
import { newYear, splitLeft } from './NightHome.tsx';

describe('New Year countdown (Tashkent time)', () => {
  it('counts to the next 1 January 00:00 in Tashkent (UTC+5)', () => {
    const now = Date.UTC(2026, 11, 19, 12, 0, 0);
    expect(newYear(now)).toEqual({ at: Date.UTC(2026, 11, 31, 19, 0, 0), year: 2027 });
  });
  it('switches to the following year exactly at Tashkent midnight, not at UTC midnight', () => {
    expect(newYear(Date.UTC(2026, 11, 31, 18, 59, 59)).year).toBe(2027);
    expect(newYear(Date.UTC(2026, 11, 31, 19, 0, 0)).year).toBe(2028);
  });
  it('splits the time left into days, hours, minutes, seconds and never goes negative', () => {
    expect(splitLeft(((12 * 24 + 8) * 3600 + 41 * 60 + 27) * 1000 + 999)).toEqual([12, 8, 41, 27]);
    expect(splitLeft(0)).toEqual([0, 0, 0, 0]);
    expect(splitLeft(-5000)).toEqual([0, 0, 0, 0]);
  });
});
