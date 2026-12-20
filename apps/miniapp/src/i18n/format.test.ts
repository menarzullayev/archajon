// decision 90: one date shape for every app language: day first, dots, the 24-hour clock, Latin digits.
import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './format.ts';
import { LANGS } from './translate.ts';

describe('dates in the app language (decision 90)', () => {
  const at = new Date(2026, 11, 20, 15, 33);   // local time, so the test is the same on every machine
  it.each(LANGS)('%s: 20.12.2026, 15:33 and 20.12.2026', (lang) => {
    expect(formatDateTime(at, lang)).toBe('20.12.2026, 15:33');
    expect(formatDate(at, lang)).toBe('20.12.2026');
  });
  it('the 24-hour clock: 00:05 is not 12:05 AM', () => {
    expect(formatDateTime(new Date(2026, 0, 1, 0, 5), 'en')).toBe('01.01.2026, 00:05');
  });
});
