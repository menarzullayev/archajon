import { describe, expect, it } from 'vitest';
import { nextRun, parseCron } from '../src/cron.js';

const at = (iso: string, expr: string, tz = 'UTC') => nextRun(expr, new Date(iso), tz).toISOString();

describe('cron parser', () => {
  it('accepts lists, ranges, steps and rejects nonsense', () => {
    expect([...parseCron('*/15 0-2,22 * * 1-5').minute]).toEqual([0, 15, 30, 45]);
    expect([...parseCron('0 0 * * 7').dow]).toEqual([0]);
    for (const bad of ['', '* * * *', '* * * * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '*/0 * * * *', '5-1 * * * *', 'a * * * *', '1,,2 * * * *', '* * * * 8'])
      expect(() => parseCron(bad), bad).toThrow(/cron/);
  });
});

describe('nextRun (UTC)', () => {
  it('is strictly after the given instant', () => {
    expect(at('2026-12-14T10:00:00Z', '0 10 * * *')).toBe('2026-12-15T10:00:00.000Z');
    expect(at('2026-12-14T09:59:59Z', '0 10 * * *')).toBe('2026-12-14T10:00:00.000Z');
  });
  it('steps, hours and month ends', () => {
    expect(at('2026-12-14T10:07:00Z', '*/15 * * * *')).toBe('2026-12-14T10:15:00.000Z');
    expect(at('2026-12-31T23:59:30Z', '30 3 * * *')).toBe('2027-01-01T03:30:00.000Z');
    expect(at('2027-01-31T12:00:00Z', '0 0 1 * *')).toBe('2027-02-01T00:00:00.000Z');
    expect(at('2028-02-28T12:00:00Z', '0 0 29 2 *')).toBe('2028-02-29T00:00:00.000Z');   // leap day
  });
  it('day-of-week and day-of-month: both restricted means either matches; one restricted means that one', () => {
    expect(at('2026-12-14T00:00:00Z', '0 8 * * 1')).toBe('2026-12-14T08:00:00.000Z');       // Monday
    expect(at('2026-12-14T12:00:00Z', '0 8 * * 1')).toBe('2026-12-21T08:00:00.000Z');
    expect(at('2026-12-14T12:00:00Z', '0 8 15 * 3')).toBe('2026-12-15T08:00:00.000Z');       // both restricted: the 15th (a Tuesday) matches by day-of-month
    expect(at('2026-12-16T12:00:00Z', '0 8 20 * 5')).toBe('2026-12-18T08:00:00.000Z');       // Friday 18th comes before the 20th
  });
  it('an impossible date fails instead of looping forever', () => {
    expect(() => nextRun('0 0 31 2 *', new Date('2026-01-01T00:00:00Z'))).toThrow('no matching time');
  });
});

describe('nextRun (time zones)', () => {
  it('Asia/Tashkent is UTC+5 all year', () => {
    expect(at('2026-12-14T00:00:00Z', '30 3 * * *', 'Asia/Tashkent')).toBe('2026-12-14T22:30:00.000Z');   // 05:00 local: today's 03:30 has passed
    expect(at('2026-12-14T22:30:00Z', '30 3 * * *', 'Asia/Tashkent')).toBe('2026-12-15T22:30:00.000Z');
  });
  it('Europe/Berlin follows daylight saving: 03:30 local is UTC+1 in winter and UTC+2 in summer', () => {
    expect(at('2026-12-14T00:00:00Z', '30 3 * * *', 'Europe/Berlin')).toBe('2026-12-14T02:30:00.000Z');
    expect(at('2026-07-14T00:00:00Z', '30 3 * * *', 'Europe/Berlin')).toBe('2026-07-14T01:30:00.000Z');
  });
  it('a local time skipped by the spring-forward gap is not invented (02:30 on 2027-03-28 does not exist in Berlin)', () => {
    expect(at('2027-03-27T12:00:00Z', '30 2 * * *', 'Europe/Berlin')).toBe('2027-03-29T00:30:00.000Z');   // next real 02:30 is on the 29th (UTC+2)
  });
  it('rejects an unknown time zone', () => {
    expect(() => nextRun('0 0 * * *', new Date(), 'Mars/Base')).toThrow();
  });
});
