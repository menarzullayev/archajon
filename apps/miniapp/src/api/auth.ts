import { unwrap, type Api } from './client.ts';
import { setToken } from './session.ts';

/** Exchanges the signed Telegram initData for a session token (POST /v1/auth). initData is never logged or stored. */
export async function signIn(api: Api, initData: string, startParam?: string) {
  const r = await unwrap(api.POST('/v1/auth', { body: { initData, ...(startParam ? { startParam } : {}) } }));
  setToken(r.token);
  return r.user;
}
