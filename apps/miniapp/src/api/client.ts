import createClient, { type Middleware } from 'openapi-fetch';
import { ApiFailure } from './errors.ts';
import type { paths } from './schema.ts';

export interface ApiOptions {
  baseUrl: string;
  getToken: () => string | null;
  fetch?: typeof fetch;
}

export function createApi(o: ApiOptions) {
  const client = createClient<paths>({ baseUrl: o.baseUrl, ...(o.fetch ? { fetch: o.fetch } : {}) });
  const bearer: Middleware = {
    onRequest({ request }) {
      const t = o.getToken();
      if (t) request.headers.set('authorization', `Bearer ${t}`);
      return request;
    },
  };
  client.use(bearer);
  return client;
}
export type Api = ReturnType<typeof createApi>;

/** Resolves with the body of a 2xx answer, throws ApiFailure otherwise (also when the network is down). */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let r;
  try { r = await call; } catch { throw new ApiFailure(0, 'NETWORK'); }
  if (r.data !== undefined) return r.data;
  const body = r.error as { error?: unknown } | undefined;
  throw new ApiFailure(r.response.status, typeof body?.error === 'string' ? body.error : 'INTERNAL');
}
