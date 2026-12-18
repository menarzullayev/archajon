import { describe, expect, it } from 'vitest';
import { gateStep } from './onboarding.ts';

describe('onboarding v2: the gate', () => {
  it('the gate asks for the terms first, then the age, then lets the person act', () => {
    expect(gateStep({ consent: false, age: null })).toBe('/consent');
    expect(gateStep({ consent: false, age: '18' })).toBe('/consent');
    expect(gateStep({ consent: true, age: null })).toBe('/age');
    expect(gateStep({ consent: true, age: '16' })).toBeNull();
  });
});
