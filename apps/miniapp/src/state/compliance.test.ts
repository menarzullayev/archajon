import { beforeEach, describe, expect, it, vi } from 'vitest';

// the module talks to the real `api` singleton: replace it with a recorder
const calls: { method: string; path: string; body?: unknown }[] = [];
let ageAnswer: () => { data?: unknown; error?: unknown; response: { status: number } } = () => ({ data: { band: '18plus', allowed: true, blocked: false }, response: { status: 200 } });
vi.mock('../api/index.ts', () => ({
  api: {
    GET: async (path: string) => { calls.push({ method: 'GET', path }); return { data: { required: { terms: 'v7', privacy: 'v8', marketing: 'm1' }, consents: {}, accepted: false, age: { band: '16_17', allowed: true } }, response: { status: 200 } }; },
    POST: async (path: string, o: { body: unknown }) => { calls.push({ method: 'POST', path, body: o.body }); return { data: { id: 1, created: true }, response: { status: 201 } }; },
    PUT: async (path: string, o: { body: unknown }) => { calls.push({ method: 'PUT', path, body: o.body }); return ageAnswer(); },
  },
}));
import { recordAge, recordConsent } from './compliance.ts';
import { resetOnboarding } from './onboarding.ts';

const stored = () => JSON.parse(localStorage.getItem('archajon.onboarding') ?? 'null');
beforeEach(() => { calls.length = 0; resetOnboarding(); ageAnswer = () => ({ data: { band: '18plus', allowed: true, blocked: false }, response: { status: 200 } }); });

describe('consent and age go to the API (FLOWS-2), the local copy is only a cache', () => {
  it('accepts terms and privacy at the versions the server asks for, then remembers it locally', async () => {
    await recordConsent();
    expect(calls).toEqual([
      { method: 'GET', path: '/v1/me/consents' },
      { method: 'POST', path: '/v1/me/consents', body: { kind: 'terms', version: 'v7', granted: true } },
      { method: 'POST', path: '/v1/me/consents', body: { kind: 'privacy', version: 'v8', granted: true } },
    ]);
    expect(stored()).toMatchObject({ consent: true });
  });

  it('maps each band to the API band and stores it only when the server allows it', async () => {
    for (const [band, api] of [['13', '13_15'], ['16', '16_17'], ['18', '18plus']] as const) {
      ageAnswer = () => ({ data: { band: api, allowed: true, blocked: false }, response: { status: 200 } });
      expect(await recordAge(band)).toBe(true);
      expect(calls.at(-1)).toEqual({ method: 'PUT', path: '/v1/me/age', body: { band: api } });
      expect(stored()).toMatchObject({ age: band });
    }
  });

  it('under 13 and a band the country rule refuses store nothing and say "not allowed"', async () => {
    ageAnswer = () => ({ data: { band: 'under13', allowed: false, blocked: true }, response: { status: 200 } });
    expect(await recordAge('u13')).toBe(false);
    expect(calls.at(-1)!.body).toEqual({ band: 'under13' });
    expect(stored()).toBeNull();
    ageAnswer = () => ({ data: { band: '13_15', allowed: false, blocked: false }, response: { status: 200 } });
    expect(await recordAge('13')).toBe(false);
    expect(stored()).toBeNull();
  });

  it('when the server already has a DIFFERENT band, the server\'s band wins (AGE_ALREADY_SET)', async () => {
    ageAnswer = () => ({ error: { error: 'AGE_ALREADY_SET' }, response: { status: 409 } });
    expect(await recordAge('18')).toBe(true);
    expect(stored()).toMatchObject({ age: '16' });
  });

  it('any other API failure is thrown to the screen and stores nothing', async () => {
    ageAnswer = () => ({ error: { error: 'INTERNAL' }, response: { status: 500 } });
    await expect(recordAge('18')).rejects.toMatchObject({ status: 500 });
    expect(stored()).toBeNull();
  });
});
