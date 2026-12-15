import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from './client.ts';
import { deviceTimezone, resetTimezoneSync, syncTimezone } from './timezone.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function mocked(status = 200) {
  const calls: { method: string; body: unknown }[] = [];
  const fetch = vi.fn(async (r: Request) => { calls.push({ method: r.method, body: await r.clone().json().catch(() => null) }); return status === 200 ? json(200, { region: null, languageCode: 'uz', timezone: 'Europe/Istanbul' }) : json(status, { error: status === 429 ? 'TIMEZONE_LIMIT' : 'BAD_TIMEZONE' }); }) as unknown as typeof globalThis.fetch;
  return { calls, api: createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch }) };
}
afterEach(resetTimezoneSync);

describe('syncTimezone (W3)', () => {
  it('sends the device zone once when it differs from the saved one', async () => {
    const { api, calls } = mocked();
    expect(await syncTimezone(api, 'Asia/Tashkent', 'Europe/Istanbul')).toBe(true);
    expect(calls).toEqual([{ method: 'PUT', body: { timezone: 'Europe/Istanbul' } }]);
    expect(await syncTimezone(api, 'Asia/Tashkent', 'Europe/Istanbul')).toBe(false);   // not again in this app start
    expect(calls).toHaveLength(1);
  });
  it('sends nothing when the zone is the same, unknown, or the server did not say its own', async () => {
    const { api, calls } = mocked();
    expect(await syncTimezone(api, 'Asia/Tashkent', 'Asia/Tashkent')).toBe(false);
    expect(await syncTimezone(api, 'Asia/Tashkent', null)).toBe(false);
    expect(await syncTimezone(api, undefined, 'Europe/Istanbul')).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it('a refusal (bad zone, limit) is swallowed and not retried', async () => {
    for (const status of [400, 429]) {
      resetTimezoneSync();
      const { api, calls } = mocked(status);
      expect(await syncTimezone(api, 'Asia/Tashkent', 'Europe/Istanbul')).toBe(false);
      expect(await syncTimezone(api, 'Asia/Tashkent', 'Europe/Istanbul')).toBe(false);
      expect(calls).toHaveLength(1);
    }
  });
  it('deviceTimezone reads Intl and survives a platform without it', () => {
    expect(deviceTimezone()).toMatch(/^[A-Za-z_]+(\/[A-Za-z_+\-0-9]+)*$/);
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => { throw new Error('no intl'); });
    expect(deviceTimezone()).toBeNull();
    spy.mockRestore();
  });
});
