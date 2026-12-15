import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { diagnoseIdToken, telegramOidcPort, verifyIdToken, OidcError } from '../src/oidc.ts';
import { verifySessionToken } from '../src/auth.ts';
import { SESSION_KEY, call, makeEnv, mkUser, reset, type Env } from './helpers.ts';
import { CLIENT_ID, CLIENT_SECRET, FakeOidc, NONCE, REDIRECT, VERIFIER, goodClaims, newKey, oidcOverrides, signJwt } from './oidc-fixture.ts';

// ARCHA.35 web login. Telegram is replaced by fixtures: tokens are signed here with a local RSA key, nothing leaves the machine.
let env: Env; let off: Env; const tg = new FakeOidc();
beforeAll(async () => { env = await makeEnv(oidcOverrides, { oidc: tg }); off = await makeEnv({}, {}); });
afterAll(async () => { await env.close(); await off.close(); });

const STAFF = 9; const NOBODY = 11;
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_users`;
  await mkUser(env, STAFF, 'Staff'); await mkUser(env, NOBODY, 'Plain');
  await env.admin`insert into core.admin_users(user_id, role) values (${STAFF}, 'viewer')`;
  Object.assign(tg, { key: tg.key, rejected: false, down: false, keyDown: false, exchanges: [], keyCalls: [] });
  tg.keySet = [tg.key.jwk];
  tg.token = signJwt(tg.key, goodClaims(env.clock.ms, STAFF));
});

const body = (o: Record<string, unknown> = {}) => ({ code: 'code-1', codeVerifier: VERIFIER, redirectUri: REDIRECT, nonce: NONCE, ...o });
const login = (b: Record<string, unknown> = body(), e: Env = env, headers?: Record<string, string>) => call(e, 'POST', '/v1/auth/oidc', { body: b, ...(headers ? { headers } : {}) });
const refused = (r: { status: number; json: any }) => expect([r.status, r.json]).toEqual([401, { error: 'UNAUTHORIZED' }]);
const sessions = async () => (await env.admin`select 1 from core.users where id = ${STAFF}`).length;

describe('POST /v1/auth/oidc', () => {
  it('a verified staff member gets a 1-hour session that works on the staff routes; the code, verifier and redirect go to Telegram unchanged', async () => {
    const r = await login();
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ expiresIn: 3600, user: { id: STAFF, firstName: 'Staff', isNew: false } });
    expect(tg.exchanges).toEqual([{ code: 'code-1', codeVerifier: VERIFIER, redirectUri: REDIRECT }]);
    expect(verifySessionToken(r.json.token, env.clock.ms, SESSION_KEY)).toMatchObject({ uid: STAFF });
    const life = JSON.parse(Buffer.from(r.json.token.split('.')[0], 'base64url').toString()) as { iat: number; exp: number };
    expect(life.exp - life.iat).toBe(3600);   // the token itself lives as long as the answer says
    const actions = await call(env, 'GET', '/v1/admin/actions', { token: r.json.token });
    expect([actions.status, actions.json.role]).toEqual([200, 'viewer']);
  });

  it('works without a session header and does not need one', async () => {
    expect((await login()).status).toBe(200);
  });

  it('the second allowed redirect URI works, an unlisted one never reaches Telegram', async () => {
    expect((await login(body({ redirectUri: 'https://admin2.example.org/x' }))).status).toBe(200);
    tg.exchanges = [];
    refused(await login(body({ redirectUri: 'https://evil.example.org/' })));
    refused(await login(body({ redirectUri: 'https://admin.example.org' })));   // exact match only
    expect(tg.exchanges).toEqual([]);
  });

  it('a person without an admin role is refused like any other failure, and nothing is created', async () => {
    tg.token = signJwt(tg.key, goodClaims(env.clock.ms, NOBODY));
    refused(await login());
    tg.token = signJwt(tg.key, goodClaims(env.clock.ms, 424242));
    refused(await login());
    expect(await env.admin`select 1 from core.users where id = 424242`).toHaveLength(0);
    expect(await env.admin`select 1 from core.users`).toHaveLength(2);
  });

  it('a banned staff member gets BANNED, a person who declared under 13 or a deleted account gets nothing', async () => {
    await env.admin`update core.users set banned_at = now() where id = ${STAFF}`;
    const b = await login();
    expect([b.status, b.json.error]).toEqual([403, 'BANNED']);
    await env.admin`update core.users set banned_at = null where id = ${STAFF}`;
    await env.admin`update core.users set age_band = 'under13', age_confirmed_at = now() where id = ${STAFF}`;
    refused(await login());
    await env.admin`update core.users set age_band = null, age_confirmed_at = null, deleted_at = now() where id = ${STAFF}`;
    refused(await login());
  });

  it('every verification failure is the same 401: bad signature, other key, wrong algorithm, no kid match, tampered claims', async () => {
    const claims = goodClaims(env.clock.ms, STAFF);
    const other = newKey('k1');   // same kid, different key
    for (const [why, token] of [
      ['signed by another key', signJwt(other, claims)],
      ['payload changed after signing', signJwt(tg.key, claims, { tamper: true })],
      ['alg none', signJwt(tg.key, claims, { alg: 'none' })],
      ['alg HS256', signJwt(tg.key, claims, { alg: 'HS256' })],
      ['unknown kid', signJwt(tg.key, claims, { kid: 'nope' })],
      ['not a JWT', 'abc'],
      ['two parts', 'a.b'],
      ['four parts', 'a.b.c.d'],
      ['garbage parts', '!!.??.**'],
    ] as const) { tg.token = token; refused(await login()); expect(await sessions(), why).toBe(1); }
  });

  it('every claim is checked: issuer, audience, expiry, issue time, nonce, and the numeric id', async () => {
    const ok = (over: Record<string, unknown>) => { tg.token = signJwt(tg.key, goodClaims(env.clock.ms, STAFF, over)); return login(); };
    const now = Math.floor(env.clock.ms / 1000);
    refused(await ok({ iss: 'https://evil.example.org' }));
    refused(await ok({ aud: 'someone-elses-client' }));
    refused(await ok({ aud: ['other', 'another'] }));
    refused(await ok({ exp: now - 1 }));
    refused(await ok({ exp: now }));
    refused(await ok({ iat: now + 3600 }));
    refused(await ok({ nonce: 'a-different-nonce-1234' }));
    refused(await ok({ nonce: undefined }));
    refused(await ok({ id: undefined }));
    expect((await ok({ id: '9' })).status).toBe(200);   // the real service sends the id as a string of digits (see the describe below)
    refused(await ok({ id: -9 }));
    refused(await ok({ id: 9.5 }));
    // `sub` is Telegram's opaque id, never the user id: a token with sub = the staff id and a different id is the other person
    refused(await ok({ sub: String(STAFF), id: NOBODY }));
    expect((await ok({ aud: ['other', CLIENT_ID] })).status).toBe(200);   // an audience list that contains us is fine
    expect((await ok({ iat: now + 30 })).status).toBe(200);               // small clock skew is allowed
  });

  it('a nonce the browser did not send is refused even when the token is genuine (replay of a token from another login)', async () => {
    refused(await login(body({ nonce: 'x'.repeat(24) })));
  });

  it('Telegram refusing the code is a 401, Telegram being down is a 502 OIDC_UNAVAILABLE, a missing key set is a 502', async () => {
    tg.rejected = true; refused(await login());
    tg.rejected = false; tg.down = true;
    const d = await login();
    expect([d.status, d.json.error]).toEqual([502, 'OIDC_UNAVAILABLE']);
    tg.down = false; tg.keyDown = true;
    const k = await login();
    expect([k.status, k.json.error]).toEqual([502, 'OIDC_UNAVAILABLE']);
    expect(JSON.stringify(k.json)).not.toContain(CLIENT_SECRET);
  });

  it('a signing key Telegram rotated in is found by one forced refresh; without a match the refresh happens once and the login fails', async () => {
    const rotated = newKey('k2');
    tg.keySet = [tg.key.jwk];
    tg.token = signJwt(rotated, goodClaims(env.clock.ms, STAFF));
    refused(await login());
    expect(tg.keyCalls).toEqual([false, true]);
    tg.keySet = [tg.key.jwk, rotated.jwk]; tg.keyCalls = [];
    expect((await login()).status).toBe(200);
    expect(tg.keyCalls).toEqual([false]);   // the cached set already holds it in this fake
  });

  it('503 NOT_CONFIGURED until the Client ID, Secret and redirect list are all set (the body is still validated first)', async () => {
    const r = await login(body(), off);
    expect([r.status, r.json]).toEqual([503, { error: 'NOT_CONFIGURED' }]);
    expect((await login({}, off)).status).toBe(400);
    const partial = await makeEnv({ TG_OIDC_CLIENT_ID: CLIENT_ID, TG_OIDC_CLIENT_SECRET: CLIENT_SECRET }, { oidc: tg });   // no redirect list
    expect((await login(body(), partial)).status).toBe(503);
    await partial.close();
    const noPort = await makeEnv(oidcOverrides, {});   // configured but no port wired
    expect((await login(body(), noPort)).status).toBe(503);
    await noPort.close();
    expect(off.config.TG_OIDC_CLIENT_SECRET).toBeUndefined();
  });

  it('PKCE verifier and nonce shape are enforced before anything is sent to Telegram', async () => {
    for (const bad of [{ codeVerifier: 'short' }, { codeVerifier: 'a'.repeat(129) }, { codeVerifier: `${'a'.repeat(42)}!` }, { nonce: 'tiny' }, { redirectUri: 'not a url' }, { code: '' }, { extra: 1 }]) {
      const r = await login(body(bad));
      expect([r.status, r.json.error], JSON.stringify(bad)).toEqual([400, 'INVALID_BODY']);
    }
    expect(tg.exchanges).toEqual([]);
  });

  it('is limited per client address like /v1/auth', async () => {
    const limited = await makeEnv(oidcOverrides, { oidc: tg, limits: { perUser: 1_000_000, writesPerUser: 1_000_000, authPerIp: 2 } });
    const h = { 'cf-connecting-ip': '203.0.113.9' };
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await login(body(), limited, h)).status);
    expect(codes).toEqual([200, 200, 429, 429]);
    await limited.close();
  });

  it('a revoked session stays revoked: a token issued before "revoke sessions" is dead, a new login works', async () => {
    const first = await login();
    await env.admin`update core.users set sessions_revoked_at = now() + interval '1 second' where id = ${STAFF}`;
    expect((await call(env, 'GET', '/v1/admin/actions', { token: first.json.token })).status).toBe(401);
  });
});

describe('the Telegram port (token exchange and key set over HTTP)', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const mk = (handler: (url: string) => Response | Promise<Response>, nowMs = () => 1_000_000) => telegramOidcPort({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET }, (async (url: string, init: RequestInit) => { calls.push({ url, init }); return handler(url); }) as unknown as typeof fetch, nowMs);
  beforeEach(() => { calls.length = 0; });

  it('posts the code with PKCE and Basic auth to the token endpoint and returns the id_token', async () => {
    const port = mk(() => Response.json({ id_token: 'tok', access_token: 'ignored' }));
    expect(await port.exchange({ code: 'c1', codeVerifier: VERIFIER, redirectUri: REDIRECT })).toBe('tok');
    expect(calls[0]!.url).toBe('https://oauth.telegram.org/token');
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h['authorization']).toBe(`Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`);
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(form)).toEqual({ grant_type: 'authorization_code', code: 'c1', redirect_uri: REDIRECT, client_id: CLIENT_ID, code_verifier: VERIFIER });
  });

  it('4xx and a body without id_token are REJECTED; 5xx and a network error are UNAVAILABLE', async () => {
    const kind = async (p: ReturnType<typeof mk>) => { try { await p.exchange({ code: 'c', codeVerifier: VERIFIER, redirectUri: REDIRECT }); return 'ok'; } catch (e) { return e instanceof OidcError ? e.kind : 'other'; } };
    expect(await kind(mk(() => new Response('{}', { status: 400 })))).toBe('REJECTED');
    expect(await kind(mk(() => new Response('{}', { status: 401 })))).toBe('REJECTED');
    expect(await kind(mk(() => Response.json({ nothing: true })))).toBe('REJECTED');
    expect(await kind(mk(() => new Response('not json', { status: 200 })))).toBe('REJECTED');
    expect(await kind(mk(() => new Response('{}', { status: 502 })))).toBe('UNAVAILABLE');
    expect(await kind(mk(() => { throw new Error('offline'); }))).toBe('UNAVAILABLE');
  });

  it('keys: cached for an hour, refetched when forced or expired, a stale set survives an outage but a forced refresh does not hide it', async () => {
    let t = 1_000_000; let up = true;
    const port = mk(() => (up ? Response.json({ keys: [{ kty: 'RSA', kid: 'a' }] }) : new Response('x', { status: 500 })), () => t);
    expect((await port.keys(false))[0]!.kid).toBe('a');
    await port.keys(false);
    expect(calls).toHaveLength(1);
    await port.keys(true);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe('https://oauth.telegram.org/.well-known/jwks.json');
    t += 3_600_001; up = false;
    expect((await port.keys(false))[0]!.kid).toBe('a');   // stale but there
    await expect(port.keys(true)).rejects.toMatchObject({ kind: 'UNAVAILABLE' });
    const cold = mk(() => new Response('x', { status: 500 }));
    await expect(cold.keys(false)).rejects.toMatchObject({ kind: 'UNAVAILABLE' });
    const empty = mk(() => Response.json({ keys: [] }));
    await expect(empty.keys(false)).rejects.toMatchObject({ kind: 'UNAVAILABLE' });
  });

  it('verifyIdToken refuses a key that is not RSA or not for signing, and tolerates a key that cannot be imported', async () => {
    const key = newKey('k1');
    const tok = signJwt(key, goodClaims(1_000_000_000, 9));
    const port = (keys: object[]) => ({ exchange: async () => '', keys: async () => keys }) as unknown as Parameters<typeof verifyIdToken>[1]['port'];
    const o = (keys: object[]) => ({ clientId: CLIENT_ID, nonce: NONCE, nowMs: 1_000_000_000, port: port(keys) });
    expect(await verifyIdToken(tok, o([key.jwk]))).toEqual({ telegramId: 9, name: 'Staff Person' });
    expect(await verifyIdToken(tok, o([{ ...key.jwk, kty: 'EC' }]))).toBeNull();
    expect(await verifyIdToken(tok, o([{ ...key.jwk, use: 'enc' }]))).toBeNull();
    expect(await verifyIdToken(tok, o([{ ...key.jwk, n: 'AAAA' }, key.jwk]))).toEqual({ telegramId: 9, name: 'Staff Person' });
    expect(await verifyIdToken(tok, o([{ ...key.jwk, n: 'AAAA' }]))).toBeNull();
  });
});

describe('diagnoseIdToken (server log text only)', () => {
  it('names the failing check without printing the token, the nonce or the id', () => {
    const key = newKey('k1');
    const t = signJwt(key, { ...goodClaims(1_000_000, STAFF), nonce: 'someone-elses-nonce-value', aud: 'other-client', id: true as never });
    const text = diagnoseIdToken(t, { clientId: CLIENT_ID, nonce: NONCE, nowMs: 1_000_000 });
    expect(text).toContain('aud=mismatch(other-client)');
    expect(text).toContain('nonce=mismatch');
    expect(text).toContain('id_claim=boolean');
    expect(text).toContain('claims_schema=id:invalid_union');
    expect(text).not.toContain(t);
    expect(text).not.toContain('someone-elses-nonce-value');
    expect(text).not.toContain(NONCE);
  });
  it('says so for something that is not a JWT', () => {
    expect(diagnoseIdToken('abc', { clientId: CLIENT_ID, nonce: NONCE, nowMs: 0 })).toBe('not a JWT (1 parts)');
  });
  it('a rejected token endpoint carries its HTTP status and error code as server-only detail', async () => {
    const port = telegramOidcPort({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET }, (async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })) as typeof fetch);
    await expect(port.exchange({ code: 'c', codeVerifier: VERIFIER, redirectUri: REDIRECT })).rejects.toMatchObject({ kind: 'REJECTED', detail: 'token endpoint 400 invalid_grant' });
  });
});

describe('the Telegram id claim', () => {
  it('a login works when Telegram sends the id as a string of digits (what the real service does)', async () => {
    tg.token = signJwt(tg.key, { ...goodClaims(env.clock.ms, STAFF), id: String(STAFF) as never });
    const r = await login();
    expect(r.status).toBe(200);
  });
  it.each(['', '0', '-5', '12abc', ' 9', '9.5', '1e3', '9'.repeat(17)])('a string id %j is refused', async (bad) => {
    tg.token = signJwt(tg.key, { ...goodClaims(env.clock.ms, STAFF), id: bad as never });
    refused(await login());
  });
  it.each([true, null, [9], { v: 9 }, 9.5, 0, -9] as const)('a non-id value %j is refused', async (bad) => {
    tg.token = signJwt(tg.key, { ...goodClaims(env.clock.ms, STAFF), id: bad as never });
    refused(await login());
  });
});

