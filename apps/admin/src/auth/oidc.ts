// Telegram "Log In With Telegram" = OpenID Connect, Authorization Code + PKCE (S256). The browser only starts the flow and hands the
// one-time code to our API (POST /v1/auth/oidc, see docs/admin/UI-GAPS.md); the API holds the client secret, exchanges the code and
// verifies the id_token (RS256 via JWKS: iss, aud, exp, nonce). Nothing secret lives here.
import { OIDC_AUTH_URL } from '../config.ts';
import { ApiFailure } from '../api/errors.ts';

const KEY = 'archajon.admin.oidc';
const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function challengeOf(verifier: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}
export interface Pending { verifier: string; state: string; nonce: string; redirectUri: string }

export function buildAuthUrl(p: { clientId: string; redirectUri: string; state: string; nonce: string; challenge: string }): string {
  const u = new URL(OIDC_AUTH_URL);
  u.search = new URLSearchParams({ client_id: p.clientId, redirect_uri: p.redirectUri, response_type: 'code', scope: 'openid profile', state: p.state, nonce: p.nonce, code_challenge: p.challenge, code_challenge_method: 'S256' }).toString();
  return u.toString();
}
/** The page the browser comes back to: this app's own URL without query and hash. */
export const redirectUri = (loc: Location = window.location) => `${loc.origin}${loc.pathname}`;

export async function startLogin(clientId: string, go: (url: string) => void = (u) => window.location.assign(u)): Promise<void> {
  const verifier = rand(48);
  const p: Pending = { verifier, state: rand(), nonce: rand(), redirectUri: redirectUri() };
  sessionStorage.setItem(KEY, JSON.stringify(p));
  go(buildAuthUrl({ clientId, redirectUri: p.redirectUri, state: p.state, nonce: p.nonce, challenge: await challengeOf(verifier) }));
}

export type Callback = { kind: 'none' } | { kind: 'error'; code: string } | { kind: 'code'; code: string; pending: Pending };
/** Reads ?code&state (or ?error) from the return URL; the state must equal the one we stored (CSRF), and is single use. */
export function readCallback(search: string, storage: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage): Callback {
  const q = new URLSearchParams(search);
  if (!q.has('code') && !q.has('error')) return { kind: 'none' };
  const raw = storage.getItem(KEY);
  storage.removeItem(KEY);
  let pending: Pending | null = null;
  try { pending = raw ? (JSON.parse(raw) as Pending) : null; } catch { pending = null; }
  if (q.has('error') || !pending || q.get('state') !== pending.state || !q.get('code')) return { kind: 'error', code: 'UNAUTHORIZED' };
  return { kind: 'code', code: q.get('code')!, pending };
}

/** API contract: POST /v1/auth/oidc {code, codeVerifier, redirectUri, nonce} -> {token, expiresIn, user}. */
export async function exchangeCode(base: string, c: { code: string; pending: Pending }, f: typeof fetch = (...a) => globalThis.fetch(...a)): Promise<string> {
  let r: Response;
  try {
    r = await f(`${base}/v1/auth/oidc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c.code, codeVerifier: c.pending.verifier, redirectUri: c.pending.redirectUri, nonce: c.pending.nonce }) });
  } catch { throw new ApiFailure(0, 'NETWORK'); }
  const body = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!r.ok || !body.token) throw new ApiFailure(r.status, body.error ?? 'INTERNAL');
  return body.token;
}
