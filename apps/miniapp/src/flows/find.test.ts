import { describe, expect, it } from 'vitest';
import { isFindNumber, normalizeFindNumber } from './find.ts';

describe('find by number input (idea 13)', () => {
  it('keeps digits only, at most six, and searches only a full six-digit number', () => {
    expect(normalizeFindNumber('12-34 56789')).toBe('123456');
    expect(normalizeFindNumber('abc')).toBe('');
    expect(isFindNumber('123456')).toBe(true);
    for (const bad of ['12345', '1234567', '12a456', '']) expect(isFindNumber(bad)).toBe(false);
  });
});
