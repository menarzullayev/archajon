import { API_BASE } from '../config.ts';
import { createApi } from './client.ts';
import { getToken } from './session.ts';

// the fetch is looked up per call so tests (and Playwright) can replace globalThis.fetch
export const api = createApi({ baseUrl: API_BASE || window.location.origin, getToken, fetch: (r) => globalThis.fetch(r) });
