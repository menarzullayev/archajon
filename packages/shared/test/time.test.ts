import { describe, expect, it } from 'vitest';
import { DEFAULT_ZONE, countdown, dateIn, safeZone, whenIn } from '../src/time.js';

describe('time helpers', () => {
  it('a bad or missing zone falls back to the default one', () => {
    expect(safeZone(null)).toBe(DEFAULT_ZONE);
    expect(safeZone('Not/AZone')).toBe(DEFAULT_ZONE);
    expect(safeZone('Europe/Moscow')).toBe('Europe/Moscow');
  });
  it('prints the date and the reset time in the person\'s zone', () => {
    expect(dateIn('2026-12-31T20:00:00Z', 'Asia/Tashkent')).toBe('2027-01-01');
    expect(dateIn('2026-12-31T20:00:00Z', 'UTC')).toBe('2026-12-31');
    expect(whenIn('2026-12-17T19:00:00Z', 'Asia/Tashkent')).toBe('18.12 00:00');
  });
  it('counts whole days and hours and never goes negative', () => {
    expect(countdown('2027-01-01T00:00:00Z', new Date('2026-12-30T12:00:00Z'))).toEqual({ d: 1, h: 12 });
    expect(countdown('2027-01-01T00:00:00Z', new Date('2027-02-01T00:00:00Z'))).toEqual({ d: 0, h: 0 });
  });
});
