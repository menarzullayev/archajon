/** Same origin in production (the API serves /v1/*), the Vite proxy in dev. */
export const API_BASE = import.meta.env.VITE_API_BASE ?? '';
/** Telegram "Log In With Telegram" (OIDC) Client ID from BotFather. Unset = web sign-in is disabled with a message. */
export const OIDC_CLIENT_ID = (import.meta.env.VITE_TG_OIDC_CLIENT_ID as string | undefined) ?? '';
export const OIDC_AUTH_URL = 'https://oauth.telegram.org/auth';
