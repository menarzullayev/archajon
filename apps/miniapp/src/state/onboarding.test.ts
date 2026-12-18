import { describe, expect, it } from 'vitest';
import { gateStep, nextStep } from './onboarding.ts';

describe('onboarding v2', () => {
  it('first run asks only for the language; consent and age are no longer up front', () => {
    expect(nextStep({ consent: false, age: null }, false)).toBe('/language');
    expect(nextStep({ consent: false, age: null }, true)).toBeNull();
    expect(nextStep({ consent: true, age: '18' }, true)).toBeNull();
  });

  it('the gate asks for the terms first, then the age, then lets the person act', () => {
    expect(gateStep({ consent: false, age: null })).toBe('/consent');
    expect(gateStep({ consent: false, age: '18' })).toBe('/consent');
    expect(gateStep({ consent: true, age: null })).toBe('/age');
    expect(gateStep({ consent: true, age: '16' })).toBeNull();
  });
});
