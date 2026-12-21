import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/** Timing-safe string comparison that tolerates different lengths. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();

const TgUser = z.object({
  id: z.number().int().positive().safe(),
  first_name: z.string().min(1).max(64),
  username: z.string().max(64).optional(),
  language_code: z.string().max(16).optional(),
  is_premium: z.boolean().optional(),
});

export interface InitDataUser {
  id: number;
  firstName: string;
  username: string | null;
  languageCode: string;
  isPremium: boolean;
}
export interface InitDataResult {
  user: InitDataUser;
  startParam: string | null;
}

export type InitDataFailure = 'BAD_FORMAT' | 'BAD_HASH' | 'EXPIRED' | 'FROM_FUTURE' | 'BAD_USER';

export interface InitDataOptions {
  botToken: string;
  maxAgeSeconds: number;
  nowMs: number;
}

const FUTURE_SKEW_SECONDS = 60;

/**
 * Validates Telegram Mini App initData per https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app.
 * Returns user data ONLY from the signed string, never from initDataUnsafe.
 */
export function validateInitData(raw: string, o: InitDataOptions): { ok: true; data: InitDataResult } | { ok: false; reason: InitDataFailure } {
  const params = new URLSearchParams(raw);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) return { ok: false, reason: 'BAD_FORMAT' }; // duplicate keys are ambiguous
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return { ok: false, reason: 'BAD_FORMAT' };
  params.delete('hash');

  const checkString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = hmac('WebAppData', o.botToken);
  const expected = hmac(secret, checkString).toString('hex');
  if (!safeEqual(expected, hash)) return { ok: false, reason: 'BAD_HASH' };

  const authDateRaw = params.get('auth_date');
  if (!authDateRaw || !/^\d{1,12}$/.test(authDateRaw)) return { ok: false, reason: 'BAD_FORMAT' };
  const age = Math.floor(o.nowMs / 1000) - Number(authDateRaw);
  if (age > o.maxAgeSeconds) return { ok: false, reason: 'EXPIRED' };
  if (age < -FUTURE_SKEW_SECONDS) return { ok: false, reason: 'FROM_FUTURE' };

  let userJson: unknown;
  try {
    userJson = JSON.parse(params.get('user') ?? '');
  } catch {
    return { ok: false, reason: 'BAD_USER' };
  }
  const u = TgUser.safeParse(userJson);
  if (!u.success) return { ok: false, reason: 'BAD_USER' };

  return {
    ok: true,
    data: {
      user: {
        id: u.data.id,
        firstName: u.data.first_name,
        username: u.data.username ?? null,
        languageCode: normalizeLang(u.data.language_code),
        isPremium: u.data.is_premium ?? false,
      },
      startParam: params.get('start_param'),
    },
  };
}

/** Telegram sends IETF tags like "pt-br"; the DB only accepts 2-3 lowercase letters. */
export function normalizeLang(code: string | undefined): string {
  const base = (code ?? '').split('-')[0]?.toLowerCase() ?? '';
  return /^[a-z]{2,3}$/.test(base) ? base : 'uz';
}

// ---- session tokens: base64url(payload).base64url(hmac) ----

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** `jti`: the id of the core.user_sessions row of this sign-in (tokens without one, issued before the Qurilmalar list, keep working until they expire). */
export function signSession(uid: number, nowMs: number, ttlSeconds: number, key: string, jti?: string): string {
  const iat = Math.floor(nowMs / 1000);
  const body = b64(JSON.stringify({ uid, iat, exp: iat + ttlSeconds, ...(jti ? { jti } : {}) }));
  return `${body}.${b64(hmac(key, body))}`;
}

const SessionPayload = z.object({ uid: z.number().int().positive(), iat: z.number().int(), exp: z.number().int(), jti: z.uuid().optional() });

/** Returns the user id and issue time (seconds) or null for any malformed, forged or expired token. */
export function verifySessionToken(token: string, nowMs: number, key: string): { uid: number; iat: number; jti: string | null } | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  if (!safeEqual(b64(hmac(key, parts[0])), parts[1])) return null;
  try {
    const p = SessionPayload.parse(JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')));
    return Math.floor(nowMs / 1000) < p.exp ? { uid: p.uid, iat: p.iat, jti: p.jti ?? null } : null;
  } catch {
    return null;
  }
}

/** Returns the user id or null for any malformed, forged or expired token. */
export function verifySession(token: string, nowMs: number, key: string): number | null {
  return verifySessionToken(token, nowMs, key)?.uid ?? null;
}
