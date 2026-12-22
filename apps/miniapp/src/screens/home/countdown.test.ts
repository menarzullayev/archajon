import { describe, expect, it } from 'vitest';
import { countdownParts } from './countdown.ts';

// Tashkent is UTC+5 with no daylight saving, so the instants below are easy to read.
const at = (iso: string) => new Date(iso);

describe('New Year countdown in the person\'s saved time zone (decision 2026-12-21)', () => {
  it('normal day: days, hours, minutes and seconds left to 1 Jan 00:00 in the saved zone', () => {
    const p = countdownParts(at('2026-12-20T07:00:00Z'), 'Asia/Tashkent');   // 20 Dec 12:00 in Tashkent
    expect(p).toMatchObject({ phase: 'countdown', days: 11, hours: 12, minutes: 0, seconds: 0, final: false, congrats: false, time: '12:00:00' });
  });
  it('uses the saved zone, not the device zone: the same instant reads differently in New York', () => {
    const p = countdownParts(at('2026-12-20T07:00:00Z'), 'America/New_York');   // 20 Dec 02:00 in New York
    expect(p).toMatchObject({ phase: 'countdown', days: 11, hours: 22, minutes: 0, seconds: 0 });
  });
  it('a bad or missing zone falls back to Tashkent', () => {
    expect(countdownParts(at('2026-12-20T07:00:00Z'), 'Not/AZone')).toMatchObject({ days: 11, hours: 12 });
    expect(countdownParts(at('2026-12-20T07:00:00Z'), null)).toMatchObject({ days: 11, hours: 12 });
  });
  it('last hour: from 31 Dec 23:00 in the zone the final minutes are flagged', () => {
    expect(countdownParts(at('2026-12-31T17:59:59Z'), 'Asia/Tashkent').phase).toBe('countdown');   // 22:59:59
    expect(countdownParts(at('2026-12-31T18:00:00Z'), 'Asia/Tashkent')).toMatchObject({ phase: 'final', final: true, days: 0, hours: 0, minutes: 60, seconds: 0, time: '60:00' });
    expect(countdownParts(at('2026-12-31T18:45:30Z'), 'Asia/Tashkent')).toMatchObject({ phase: 'final', final: true, minutes: 14, seconds: 30, time: '14:30' });
  });
  it('on 1 January in the zone it congratulates all day long', () => {
    expect(countdownParts(at('2026-12-31T19:00:00Z'), 'Asia/Tashkent')).toMatchObject({ phase: 'congrats', congrats: true, final: false });
    expect(countdownParts(at('2027-01-01T18:59:59Z'), 'Asia/Tashkent').phase).toBe('congrats');   // 1 Jan 23:59:59 Tashkent
  });
  it('2 January counts down to the next year, never negative', () => {
    expect(countdownParts(at('2027-01-01T19:00:00Z'), 'Asia/Tashkent')).toMatchObject({ phase: 'countdown', days: 364, hours: 0, minutes: 0, seconds: 0, final: false, congrats: false });
  });
});
