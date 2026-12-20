import { unwrap, type Api } from './client.ts';
import { setToken } from './session.ts';

/** Exchanges the signed Telegram initData for a session token (POST /v1/auth). initData is never logged or stored. */
export async function signIn(api: Api, initData: string, startParam?: string) {
  const r = await unwrap(api.POST('/v1/auth', { body: { initData, ...(startParam ? { startParam } : {}) } }));
  setToken(r.token, r.expiresIn);
  // API-GAPS #15: a blocked person gets a restricted session (decision, appeal, data rights only): the caller sends them to /blocked
  return r.restricted ? { ...r.user, restricted: true as const } : r.user;
}
