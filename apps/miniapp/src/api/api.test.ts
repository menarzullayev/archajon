import { ERRORS } from '@archajon/shared/errors';
import { DICTS, LANGS } from '@archajon/shared/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signIn } from './auth.ts';
import { createApi, unwrap } from './client.ts';
import { ApiFailure, errorKey } from './errors.ts';
import { getToken, setToken } from './session.ts';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const SECRET_INIT_DATA = 'query_id=AAH&user=%7B%22id%22%3A1%7D&hash=deadbeef';
const user = { id: 7, firstName: 'Anvar', languageCode: 'uz', region: null, isNew: true };
afterEach(() => setToken(null));

function mocked(handler: (req: Request) => Response | Promise<Response>) {
  const calls: Request[] = [];
  const fetch = vi.fn(async (input: Request) => { calls.push(input); return handler(input); }) as unknown as typeof globalThis.fetch;
  return { calls, api: createApi({ baseUrl: 'http://api.test', getToken, fetch }) };
}

describe('API client', () => {
  it('sends the session token as a bearer header once there is one, and none before', async () => {
    const { api, calls } = mocked(() => json(200, { id: 7 }));
    await api.GET('/v1/me');
    setToken('tok.en');
    await api.GET('/v1/me');
    expect(calls[0]!.headers.get('authorization')).toBeNull();
    expect(calls[1]!.headers.get('authorization')).toBe('Bearer tok.en');
  });

  it('unwrap returns the body of a 2xx answer', async () => {
    const { api } = mocked(() => json(200, { ok: true, db: 'up' }));
    expect(await unwrap(api.GET('/health'))).toEqual({ ok: true, db: 'up' });
  });

  it('unwrap maps an error body to ApiFailure(status, code) and a dead network to NETWORK', async () => {
    const down = mocked(() => json(404, { error: 'NOT_FOUND' }));
    await expect(unwrap(down.api.GET('/v1/trees/me'))).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const odd = mocked(() => new Response('<html>', { status: 502 }));
    await expect(unwrap(odd.api.GET('/v1/trees/me'))).rejects.toMatchObject({ status: 502, code: 'INTERNAL' });
    const dead = mocked(() => { throw new TypeError('Failed to fetch'); });
    await expect(unwrap(dead.api.GET('/v1/me'))).rejects.toEqual(new ApiFailure(0, 'NETWORK'));
  });
});

describe('initData exchange (signIn)', () => {
  it('POSTs initData and startParam to /v1/auth without a token, then keeps the returned token in memory', async () => {
    const { api, calls } = mocked(() => json(200, { token: 'sess.sig', expiresIn: 3600, user }));
    const log = vi.spyOn(console, 'log'), warn = vi.spyOn(console, 'warn'), err = vi.spyOn(console, 'error');
    expect(await signIn(api, SECRET_INIT_DATA, 'tree_abc')).toEqual(user);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('POST');
    expect(new URL(calls[0]!.url).pathname).toBe('/v1/auth');
    expect(calls[0]!.headers.get('authorization')).toBeNull();
    expect(await calls[0]!.json()).toEqual({ initData: SECRET_INIT_DATA, startParam: 'tree_abc' });
    expect(getToken()).toBe('sess.sig');
    for (const spy of [log, warn, err]) expect(JSON.stringify(spy.mock.calls)).not.toContain('deadbeef'); // initData is never logged
  });

  it('omits startParam when there is none and leaves no token behind on a rejected initData', async () => {
    const ok = mocked(() => json(200, { token: 't', expiresIn: 1, user }));
    await signIn(ok.api, SECRET_INIT_DATA);
    expect(await ok.calls[0]!.json()).toEqual({ initData: SECRET_INIT_DATA });
    setToken(null);
    const bad = mocked(() => json(401, { error: 'INVALID_INIT_DATA' }));
    await expect(signIn(bad.api, SECRET_INIT_DATA)).rejects.toMatchObject({ status: 401, code: 'INVALID_INIT_DATA' });
    expect(getToken()).toBeNull();
  });

  it.each([['INIT_DATA_EXPIRED', 401], ['BANNED', 403], ['RATE_LIMITED', 429]])('surfaces %s as a coded failure', async (code, status) => {
    const { api } = mocked(() => json(status, { error: code }));
    await expect(signIn(api, SECRET_INIT_DATA)).rejects.toMatchObject({ status, code });
  });
});

describe('error mapping', () => {
  it('every code in packages/shared ERRORS maps to a text that exists in all seven languages', () => {
    for (const code of Object.keys(ERRORS)) for (const l of LANGS) expect(DICTS[l][errorKey(code)]?.trim(), `${code}/${l}`).toBeTruthy();
  });
  it('maps known codes to their shared text key, network to the offline text, unknown codes to the generic one', () => {
    expect(errorKey('BANNED')).toBe(ERRORS.BANNED.i18n);
    expect(errorKey('NETWORK')).toBe('uiOfflineBody');
    expect(errorKey('NOT_A_REAL_CODE')).toBe('errInternal');
  });
});

describe('blocked person (API-GAPS #15)', () => {
  it('a restricted session still stores its token and tells the caller to open the appeal screen', async () => {
    const { api } = mocked(() => json(200, { token: 'sess.sig', expiresIn: 3600, user, restricted: true }));
    expect(await signIn(api, SECRET_INIT_DATA)).toEqual({ ...user, restricted: true });
    expect(getToken()).toBe('sess.sig');
  });
  it('an ordinary session carries no restricted flag', async () => {
    const { api } = mocked(() => json(200, { token: 't', expiresIn: 1, user, restricted: false }));
    expect(await signIn(api, SECRET_INIT_DATA)).toEqual(user);
  });
});
