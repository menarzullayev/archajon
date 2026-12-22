// The time left to New Year in four parts: the zone decides the moment, nothing is negative, the words follow the plural rules.
import { describe, expect, it } from 'vitest';
import { countdownParts, countdownText, LANGS, newYearMs, type Lang } from '../src/index.js';

const at = (iso: string) => Date.parse(iso);

describe('countdownParts: four parts, rounded down, never negative', () => {
  it('days, hours, minutes and seconds from a moment to a target', () => {
    expect(countdownParts(at('2027-01-01T00:00:00+05:00'), at('2026-12-21T14:20:00+05:00'))).toEqual({ d: 10, h: 9, m: 40, s: 0 });
  });
  it('less than one day, less than one minute', () => {
    expect(countdownParts(at('2027-01-01T00:00:00+05:00'), at('2026-12-31T23:30:00+05:00'))).toEqual({ d: 0, h: 0, m: 30, s: 0 });
    expect(countdownParts(at('2027-01-01T00:00:00+05:00'), at('2026-12-31T23:59:30+05:00'))).toEqual({ d: 0, h: 0, m: 0, s: 30 });
  });
  it('after the moment is passed: zeros, no negative number', () => {
    expect(countdownParts(at('2027-01-01T00:00:00+05:00'), at('2027-01-01T00:00:05+05:00'))).toEqual({ d: 0, h: 0, m: 0, s: 0 });
  });
});

describe('newYearMs: 1 January 00:00 in the person\'s zone (the zone boundary)', () => {
  it('the same instant is 31 December in New York and already 1 January in Tashkent', () => {
    const instant = at('2026-12-31T19:00:00Z');   // 00:00 on 1 Jan in Tashkent, 14:00 on 31 Dec in New York
    expect(newYearMs('Asia/Tashkent', instant)).toBe(at('2027-12-31T19:00:00Z'));   // the NEXT 1 Jan: 1 Jan 2028 in Tashkent
    expect(newYearMs('America/New_York', instant)).toBe(at('2027-01-01T05:00:00Z'));   // 10 hours left
    expect(countdownParts(newYearMs('America/New_York', instant), instant)).toEqual({ d: 0, h: 10, m: 0, s: 0 });
  });
  it('in December the target is next 1 January in that zone', () => {
    expect(newYearMs('Asia/Tashkent', at('2026-12-21T05:00:00Z'))).toBe(at('2026-12-31T19:00:00Z'));
  });
});

describe('countdownText: the words in every language, with the plural forms where a language has them', () => {
  it.each(LANGS)('%s: four units in one line, numbers filled in', (l) => {
    const text = countdownText(l as Lang, { d: 10, h: 7, m: 3, s: 9 });
    expect(text).toContain('10');
    expect(text).toContain('7');
    expect(text).toContain('3');
    expect(text).toContain('9');
    expect(text).not.toContain('{n}');
  });
  it('Arabic plural forms: 2 days is "يومان", 3 days a few, 11 days many', () => {
    expect(countdownText('ar', { d: 2, h: 0, m: 0, s: 0 })).toContain('يومان');
    expect(countdownText('ar', { d: 3, h: 0, m: 0, s: 0 })).toContain('3 أيام');
    expect(countdownText('ar', { d: 11, h: 0, m: 0, s: 0 })).toContain('11 يومًا');
  });
});
