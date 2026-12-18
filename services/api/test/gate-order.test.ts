import { describe, expect, it } from 'vitest';
import { assertGate } from '../src/gate.ts';

const gateError = (g: Parameters<typeof assertGate>[0]): string | null => { try { assertGate(g); return null; } catch (e) { return (e as Error).message; } };

describe('gateError: the order of what a person is missing', () => {
  const ok = { age_band: '18plus', age_ok: true, consented: true };
  it('nothing missing', () => { expect(gateError(ok)).toBeNull(); });
  it('a refused age comes first, even without consent', () => { expect(gateError({ age_band: 'under13', age_ok: false, consented: false })).toBe('AGE_RESTRICTED'); });
  it('terms before age', () => { expect(gateError({ age_band: null, age_ok: false, consented: false })).toBe('CONSENT_REQUIRED'); });
  it('then the age', () => { expect(gateError({ age_band: null, age_ok: false, consented: true })).toBe('AGE_REQUIRED'); });
});
