import { createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import { safeEqual } from './auth.ts';

/** ARCHA.35: "Log In With Telegram" = OpenID Connect, Authorization Code + PKCE. The API only exchanges the code and checks the id_token. */
export const ISSUER = 'https://oauth.telegram.org';
const TOKEN_URL = `${ISSUER}/token`;
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;
const SKEW_SECONDS = 60;
const KEYS_TTL_MS = 3_600_000;

export type OidcFailure = 'REJECTED' | 'UNAVAILABLE';
/** REJECTED: Telegram said no (bad or used code, wrong verifier). UNAVAILABLE: Telegram could not be reached or broke. */
export class OidcError extends Error {
  /** `detail` is only for the server log (HTTP status and Telegram's error code); it never reaches the client */
  constructor(readonly kind: OidcFailure, readonly detail?: string) { super(kind); }
}

export type Jwk = { kty?: string; kid?: string; use?: string; [k: string]: unknown };
/** Everything the web login needs from outside, so tests use fixtures and locally signed tokens. */
export interface OidcPort {
  exchange(a: { code: string; codeVerifier: string; redirectUri: string }): Promise<string>;
  /** refresh=true skips the cache (a token signed with an unknown kid); throws OidcError('UNAVAILABLE') when no key set can be had */
  keys(refresh: boolean): Promise<Jwk[]>;
}

export function telegramOidcPort(o: { clientId: string; clientSecret: string }, fetchFn: typeof fetch = fetch, nowMs: () => number = Date.now): OidcPort {
  let cache: { keys: Jwk[]; at: number } | null = null;
  return {
    async exchange(a) {
      let res: Response;
      try {
        res = await fetchFn(TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${o.clientId}:${o.clientSecret}`).toString('base64')}` },
          body: new URLSearchParams({ grant_type: 'authorization_code', code: a.code, redirect_uri: a.redirectUri, client_id: o.clientId, code_verifier: a.codeVerifier }),
          signal: AbortSignal.timeout(8000),
        });
      } catch { throw new OidcError('UNAVAILABLE'); }
      if (res.status >= 500) throw new OidcError('UNAVAILABLE');
      if (!res.ok) {
        const err = z.object({ error: z.string().max(60) }).safeParse(await res.json().catch(() => null));
        throw new OidcError('REJECTED', `token endpoint ${res.status}${err.success ? ` ${err.data.error}` : ''}`);
      }
      const j = z.object({ id_token: z.string().min(1) }).safeParse(await res.json().catch(() => null));
      if (!j.success) throw new OidcError('REJECTED');
      return j.data.id_token;
    },
    async keys(refresh) {
      if (cache && !refresh && nowMs() - cache.at < KEYS_TTL_MS) return cache.keys;
      try {
        const res = await fetchFn(JWKS_URL, { signal: AbortSignal.timeout(8000) });
        const j = z.object({ keys: z.array(z.record(z.string(), z.unknown())).min(1).max(20) }).safeParse(res.ok ? await res.json().catch(() => null) : null);
        if (!j.success) throw new Error('bad key set');
        cache = { keys: j.data.keys as Jwk[], at: nowMs() };
        return cache.keys;
      } catch {
        if (cache && !refresh) return cache.keys;   // a stale set beats a login outage; a forced refresh must not hide a failure
        throw new OidcError('UNAVAILABLE');
      }
    },
  };
}

const Header = z.object({ alg: z.literal('RS256'), kid: z.string().min(1).max(200).optional() });
const Claims = z.object({
  iss: z.literal(ISSUER),
  aud: z.union([z.string(), z.array(z.string()).min(1)]),
  exp: z.number().int(),
  iat: z.number().int(),
  nonce: z.string(),
  // Telegram sends the numeric user id as a JSON number in some docs and as a string of digits in practice (seen on the real service): accept both, nothing else
  id: z.union([z.number(), z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number)]).pipe(z.number().int().positive().safe()),
  name: z.string().max(200).optional(),
});
export interface VerifiedLogin { telegramId: number; name: string | null }

const json = (part: string): unknown => { try { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); } catch { return null; } };

/**
 * RS256 signature by a key of Telegram's key set, then iss, aud = our Client ID, exp, iat and the nonce the browser sent.
 * Every failure is `null`: the caller answers one 401 and never says which check failed. Throws OidcError('UNAVAILABLE') only when the key set cannot be fetched.
 * `sub` is NOT the Telegram user id (it is a long opaque id); the numeric `id` claim of the `profile` scope is.
 */
export async function verifyIdToken(token: string, o: { clientId: string; nonce: string; nowMs: number; port: OidcPort }): Promise<VerifiedLogin | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return null;
  const header = Header.safeParse(json(parts[0]!));
  if (!header.success) return null;
  const signature = Buffer.from(parts[2]!, 'base64url');
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  const matches = (keys: Jwk[]) => keys.filter((k) => k.kty === 'RSA' && (header.data.kid === undefined || k.kid === header.data.kid) && (k['use'] === undefined || k['use'] === 'sig'));
  let candidates = matches(await o.port.keys(false));
  if (candidates.length === 0) candidates = matches(await o.port.keys(true));   // a new signing key: look again once
  const signedBySomeKey = candidates.some((k) => {
    try { return verify('RSA-SHA256', signed, createPublicKey({ key: k, format: 'jwk' }), signature); } catch { return false; }
  });
  if (!signedBySomeKey) return null;
  const c = Claims.safeParse(json(parts[1]!));
  if (!c.success) return null;
  const nowS = Math.floor(o.nowMs / 1000);
  const aud = Array.isArray(c.data.aud) ? c.data.aud : [c.data.aud];
  if (!aud.includes(o.clientId)) return null;
  if (c.data.exp <= nowS || c.data.iat > nowS + SKEW_SECONDS) return null;
  if (!safeEqual(c.data.nonce, o.nonce)) return null;
  return { telegramId: c.data.id, name: c.data.name?.trim() || null };
}

/**
 * For the SERVER LOG only, after verifyIdToken refused a token: which check it most likely failed, with no token, key or personal value in the text.
 * The client always gets the same 401; this is how the operator finds out why a real login does not work.
 */
export function diagnoseIdToken(token: string, o: { clientId: string; nonce: string; nowMs: number }): string {
  const parts = token.split('.');
  if (parts.length !== 3) return `not a JWT (${parts.length} parts)`;
  const h = json(parts[0]!) as { alg?: unknown; kid?: unknown } | null;
  const c = json(parts[1]!) as Record<string, unknown> | null;
  if (!h || !c) return 'header or claims are not JSON';
  const nowS = Math.floor(o.nowMs / 1000);
  const aud = Array.isArray(c['aud']) ? (c['aud'] as unknown[]) : [c['aud']];
  const issues = Claims.safeParse(c);
  return [
    `alg=${String(h.alg)} kid=${h.kid === undefined ? 'none' : 'set'}`,
    `iss=${c['iss'] === ISSUER ? 'ok' : `other(${String(c['iss']).slice(0, 60)})`}`,
    `aud=${aud.includes(o.clientId) ? 'ok' : `mismatch(${aud.map((a) => String(a).slice(0, 20)).join('|')})`}`,
    `exp_in=${typeof c['exp'] === 'number' ? (c['exp'] as number) - nowS : 'missing'}s iat_ago=${typeof c['iat'] === 'number' ? nowS - (c['iat'] as number) : 'missing'}s`,
    `nonce=${typeof c['nonce'] !== 'string' ? 'missing' : safeEqual(c['nonce'], o.nonce) ? 'ok' : 'mismatch'}`,
    `id_claim=${typeof c['id']}`,
    `claims_schema=${issues.success ? 'ok' : issues.error.issues.map((i) => `${i.path.join('.')}:${i.code}`).join(',')}`,
    'signature=checked-by-verify (key set or signature failed if everything above is ok)',
  ].join(' ');
}

