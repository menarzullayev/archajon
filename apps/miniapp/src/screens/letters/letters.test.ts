import { afterEach, describe, expect, it, vi } from 'vitest';
import { fmtDate } from './letters.ts';

describe('fmtDate', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('keeps what the engine prints when it knows the month names', () => {
    expect(fmtDate('ru', '2026-12-14T10:00:00Z')).not.toMatch(/\bM\d/);
  });

  it('uses its own month names when the engine prints "M12 14" (no ICU data for the language)', () => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function fake() { return { format: () => 'M12 14' } as unknown as Intl.DateTimeFormat; } as unknown as typeof Intl.DateTimeFormat);
    expect(fmtDate('uz', '2026-12-14T10:00:00')).toBe('14 dek');
    expect(fmtDate('kk', '2026-01-05T10:00:00')).toBe('5 қаң.');
    expect(fmtDate('uz', '2026-12-14T10:00:00', { day: 'numeric', month: 'short', year: 'numeric' })).toBe('14 dek 2026');
    expect(fmtDate('uz', '2026-12-14T09:05:00', { dateStyle: 'long', timeStyle: 'short' })).toBe('14 dek 2026, 09:05');
  });

  it('gives an empty text for a date it cannot read', () => {
    expect(fmtDate('uz', 'not a date')).toBe('');
  });
});
