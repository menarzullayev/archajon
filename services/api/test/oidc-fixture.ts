import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { OidcError, type Jwk, type OidcPort } from '../src/oidc.ts';

export const CLIENT_ID = '7654321';
export const CLIENT_SECRET = 'oidc-secret-for-tests-only';
export const REDIRECT = 'https://admin.example.org/';
export const NONCE = 'n0nce-n0nce-n0nce-n0nce';
export const VERIFIER = 'v'.repeat(43);

const b64 = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
export interface TestKey { kid: string; privateKey: KeyObject; jwk: Jwk }
export function newKey(kid: string): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' } };
}
/** a signed JWT; every part can be bent to build the bad tokens a test needs */
export function signJwt(key: TestKey, claims: Record<string, unknown>, o: { alg?: string; kid?: string | null; tamper?: boolean } = {}): string {
  const header = { alg: o.alg ?? 'RS256', typ: 'JWT', ...(o.kid === null ? {} : { kid: o.kid ?? key.kid }) };
  const body = `${b64(header)}.${b64(claims)}`;
  const sig = createSign('RSA-SHA256').update(body).sign(key.privateKey).toString('base64url');
  return o.tamper ? `${b64(header)}.${b64({ ...claims, id: 999 })}.${sig}` : `${body}.${sig}`;
}
export const goodClaims = (nowMs: number, id: number, over: Record<string, unknown> = {}) => {
  const now = Math.floor(nowMs / 1000);
  return { iss: 'https://oauth.telegram.org', aud: CLIENT_ID, sub: '1234123412341234123', iat: now - 5, exp: now + 3600, nonce: NONCE, id, name: 'Staff Person', ...over };
};

/** Telegram, in memory: the code you exchange and the key set it publishes are whatever the test sets. */
export class FakeOidc implements OidcPort {
  key = newKey('k1');
  token = '';
  rejected = false;
  down = false;
  keySet: Jwk[] = [this.key.jwk];
  keyDown = false;
  exchanges: { code: string; codeVerifier: string; redirectUri: string }[] = [];
  keyCalls: boolean[] = [];
  async exchange(a: { code: string; codeVerifier: string; redirectUri: string }) {
    this.exchanges.push(a);
    if (this.down) throw new OidcError('UNAVAILABLE');
    if (this.rejected) throw new OidcError('REJECTED');
    return this.token;
  }
  async keys(refresh: boolean) {
    this.keyCalls.push(refresh);
    if (this.keyDown) throw new OidcError('UNAVAILABLE');
    return this.keySet;
  }
}
export const oidcOverrides = { TG_OIDC_CLIENT_ID: CLIENT_ID, TG_OIDC_CLIENT_SECRET: CLIENT_SECRET, TG_OIDC_REDIRECT_URIS: `${REDIRECT}, https://admin2.example.org/x` };
