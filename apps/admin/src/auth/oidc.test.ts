import { describe, expect, it, vi } from 'vitest';
import { buildAuthUrl, challengeOf, exchangeCode, readCallback, startLogin } from './oidc.ts';

describe('OIDC client side (code + PKCE)', () => {
  it('S256 challenge matches the RFC 7636 example', async () => {
    expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('startLogin stores verifier/state/nonce and sends the browser to Telegram with every PKCE parameter', async () => {
    sessionStorage.clear();
    const go = vi.fn();
    await startLogin('123456', go);
    const url = new URL(go.mock.calls[0]![0] as string);
    expect(url.origin + url.pathname).toBe('https://oauth.telegram.org/auth');
    const q = url.searchParams;
    expect([q.get('client_id'), q.get('response_type'), q.get('code_challenge_method'), q.get('scope')]).toEqual(['123456', 'code', 'S256', 'openid profile']);
    const stored = JSON.parse(sessionStorage.getItem('archajon.admin.oidc')!);
    expect(q.get('state')).toBe(stored.state);
    expect(q.get('nonce')).toBe(stored.nonce);
    expect(q.get('code_challenge')).toBe(await challengeOf(stored.verifier));
    expect(stored.verifier.length).toBeGreaterThanOrEqual(43);
    expect(q.get('redirect_uri')).toBe(stored.redirectUri);
  });
  it('callback: accepts a matching state once, rejects a wrong or missing state and an error answer', async () => {
    sessionStorage.clear();
    await startLogin('1', () => {});
    const st = JSON.parse(sessionStorage.getItem('archajon.admin.oidc')!);
    const ok = readCallback(`?code=abc&state=${st.state}`);
    expect(ok).toMatchObject({ kind: 'code', code: 'abc' });
    expect(sessionStorage.getItem('archajon.admin.oidc')).toBeNull();   // single use
    expect(readCallback(`?code=abc&state=${st.state}`).kind).toBe('error');
    await startLogin('1', () => {});
    expect(readCallback('?code=abc&state=forged').kind).toBe('error');
    await startLogin('1', () => {});
    expect(readCallback('?error=access_denied').kind).toBe('error');
    expect(readCallback('').kind).toBe('none');
  });
  it('exchangeCode posts the code, verifier, redirect and nonce, and maps failures', async () => {
    const pending = { verifier: 'v', state: 's', nonce: 'n', redirectUri: 'https://a/' };
    const f = vi.fn(async () => Response.json({ token: 'tok' }));
    expect(await exchangeCode('https://api', { code: 'c', pending }, f as never)).toBe('tok');
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ code: 'c', codeVerifier: 'v', redirectUri: 'https://a/', nonce: 'n' });
    await expect(exchangeCode('https://api', { code: 'c', pending }, (async () => Response.json({ error: 'UNAUTHORIZED' }, { status: 401 })) as never)).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    await expect(exchangeCode('https://api', { code: 'c', pending }, (async () => { throw new Error('down'); }) as never)).rejects.toMatchObject({ code: 'NETWORK' });
  });
  it('buildAuthUrl encodes the redirect URI', () => {
    expect(buildAuthUrl({ clientId: '1', redirectUri: 'https://a/b?c', state: 's', nonce: 'n', challenge: 'x' })).toContain('redirect_uri=https%3A%2F%2Fa%2Fb%3Fc');
  });
});
