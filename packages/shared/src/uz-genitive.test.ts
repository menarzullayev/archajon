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

describe('uzGenitive for the default tree name (owner, 2026-12-22: "narzullayev.me archasi" must read as a genitive)', () => {
  it('a name ending in a dotted vowel takes -ning, never a bare name before "archasi"', () => {
    expect(uzGenitive('narzullayev.me').endsWith('ning')).toBe(true);
    expect(uzGenitive('narzullayev.me')).not.toBe('narzullayev.me');
  });
});
