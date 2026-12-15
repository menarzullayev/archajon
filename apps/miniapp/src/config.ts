/** Where the Mini App talks to: same origin in production (archajon.bugvector.uz serves /v1/*), the Vite proxy in dev. */
export const API_BASE = import.meta.env.VITE_API_BASE ?? '';
export const PRIVACY_URL = '/legal/privacy';
export const TERMS_URL = '/legal/terms';
