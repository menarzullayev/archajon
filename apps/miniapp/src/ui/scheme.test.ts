import { describe, expect, it } from 'vitest';
import { daylightFor, hourIn } from './scheme.ts';

// 2026-12-21 05:00 UTC = 10:00 in Tashkent (UTC+5), 08:00 in Moscow, 05:00 in London
const MORNING_UTC = new Date('2026-12-21T05:00:00Z');
const EVENING_UTC = new Date('2026-12-21T14:30:00Z');   // 19:30 in Tashkent, 14:30 in London

describe('idea 46: day or night on the tree scenes', () => {
  it('follows the person\'s own time zone: day from 07:00 to 18:00', () => {
    expect(daylightFor({ stored: null, timezone: 'Asia/Tashkent', now: MORNING_UTC })).toBe('day');
    expect(daylightFor({ stored: null, timezone: 'Europe/London', now: MORNING_UTC })).toBe('night');
    expect(daylightFor({ stored: null, timezone: 'Asia/Tashkent', now: EVENING_UTC })).toBe('night');
    expect(daylightFor({ stored: null, timezone: 'Europe/London', now: EVENING_UTC })).toBe('day');
    expect(daylightFor({ stored: null, timezone: 'Asia/Tashkent', now: new Date('2026-12-21T02:00:00Z') })).toBe('day');    // 07:00 sharp
    expect(daylightFor({ stored: null, timezone: 'Asia/Tashkent', now: new Date('2026-12-21T13:00:00Z') })).toBe('night');  // 18:00 sharp
  });
  it('a look the person chose wins at any hour', () => {
    expect(daylightFor({ stored: 'dark', timezone: 'Asia/Tashkent', now: MORNING_UTC })).toBe('night');
    expect(daylightFor({ stored: 'light', timezone: 'Asia/Tashkent', now: EVENING_UTC })).toBe('day');
    expect(daylightFor({ stored: null, lookTheme: 'light', timezone: 'Asia/Tashkent', now: EVENING_UTC })).toBe('day');
    expect(daylightFor({ stored: null, lookTheme: 'aurora', timezone: 'Asia/Tashkent', now: MORNING_UTC })).toBe('night');
    expect(daylightFor({ stored: 'dark', lookTheme: 'light', now: MORNING_UTC })).toBe('night');   // the Settings scheme first
  });
  it('negative: an unknown zone falls back to the device clock; the e2e runs keep the night unless a look was chosen', () => {
    expect(hourIn('Mars/Base', MORNING_UTC)).toBe(MORNING_UTC.getHours());
    expect(daylightFor({ stored: null, timezone: 'Asia/Tashkent', now: MORNING_UTC, nightOnly: true })).toBe('night');
    expect(daylightFor({ stored: 'light', now: MORNING_UTC, nightOnly: true })).toBe('day');
  });
});
