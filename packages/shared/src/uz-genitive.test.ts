import { describe, expect, it } from 'vitest';
import { uzGenitive } from './uz-grammar.js';

describe('uzGenitive (the guest reply names the owner in Uzbek)', () => {
  it('every name takes -ning, with the hyphen rule for names that end in a non-letter', () => {
    expect(uzGenitive('Alibek')).toBe('Alibekning');
    expect(uzGenitive('Ali')).toBe('Alining');
    expect(uzGenitive('Ishoq ')).toBe('Ishoqning');
    expect(uzGenitive('narzullayev.me')).toBe('narzullayev.me-ning');
  });
});
