import { describe, expect, it, vi } from 'vitest';
import { createApi } from './client.ts';

// The bearer middleware: an expiring token is renewed before the request; a 401 is reported; the exchange itself is never held back.
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('api client session handling (decision 96)', () => {
  it('a request waits for the renewal and then sends the new token', async () => {
    let token = 'old';
    const seen: string[] = [];
    const fetchMock = vi.fn(async (req: Request) => { seen.push(req.headers.get('authorization') ?? ''); return reply(200, { ok: true }); });
    const api = createApi({
      baseUrl: 'http://api.test', getToken: () => token, fetch: fetchMock as unknown as typeof fetch,
      ensureSession: async () => { token = 'new'; },
    });
    await api.GET('/v1/me' as never, {} as never);
    expect(seen).toEqual(['Bearer new']);
  });

  it('a 401 on a session request is reported, and the exchange path is not held back by renewal', async () => {
    const unauthorized = vi.fn();
    const ensure = vi.fn(async () => undefined);
    const fetchMock = vi.fn(async (req: Request) => (new URL(req.url).pathname === '/v1/auth' ? reply(200, { token: 't', expiresIn: 900, user: {}, restricted: false }) : reply(401, { error: 'UNAUTHORIZED' })));
    const api = createApi({ baseUrl: 'http://api.test', getToken: () => 't', fetch: fetchMock as unknown as typeof fetch, ensureSession: ensure, onUnauthorized: unauthorized });
    await api.POST('/v1/auth' as never, { body: { initData: 'x' } } as never);
    expect(ensure).not.toHaveBeenCalled();                     // the exchange never waits for itself
    expect(unauthorized).not.toHaveBeenCalled();               // and a refused exchange is not a stale session
    await api.GET('/v1/me' as never, {} as never);
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });
});
