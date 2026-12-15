import { describe, expect, it } from 'vitest';
import { nextStep } from './onboarding.ts';

describe('nextStep', () => {
  it('walks language, consent, age, then lets the user in', () => {
    expect(nextStep({ consent: false, age: null }, false)).toBe('/language');
    expect(nextStep({ consent: false, age: null }, true)).toBe('/consent');
    expect(nextStep({ consent: true, age: null }, true)).toBe('/age');
    expect(nextStep({ consent: true, age: '18' }, true)).toBeNull();
  });
});
