import { API_BASE } from '../config.ts';
import { createApi } from './client.ts';
import { getToken, refusedSession, renewSession, tokenFresh } from './session.ts';

export const api = createApi({
  baseUrl: API_BASE || window.location.origin,
  getToken,
  // an expiring token renews before the request; a 401 makes the next request renew (owner decision 96)
  ensureSession: () => (tokenFresh() ? undefined : renewSession()),
  onUnauthorized: () => refusedSession(),
});
