import { describe, expect, it } from 'vitest';
import { uzDative } from '../src/uz-grammar.js';

describe('uzDative', () => {
  it('k and q take -ka / -qa, everything else -ga', () => {
    expect(uzDative('Alibek')).toBe('Alibekka');
    expect(uzDative('Ishoq')).toBe('Ishoqqa');
    expect(uzDative('Madina')).toBe('Madinaga');
    expect(uzDative('Dilshod')).toBe('Dilshodga');
    expect(uzDative('ALIBEK')).toBe('ALIBEKka');
    expect(uzDative('narzullayev.me')).toBe('narzullayev.me-ga');   // idea 45: a name with a dot keeps reading as the name
  });
  it('trailing spaces are ignored; an empty name still gets a suffix without throwing', () => {
    expect(uzDative('Aziza  ')).toBe('Azizaga');
    expect(uzDative('')).toBe('ga');
  });
});
