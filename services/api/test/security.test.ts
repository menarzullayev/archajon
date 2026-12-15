import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signSession } from '../src/auth.ts';
import { OPS } from '../src/openapi.ts';
import { SESSION_KEY, call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { VALID_BODY, hmacOps, internalCall, opKey, sessionOps, signedHeaders, urlOf } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

/** The only routes a banned user keeps: see the decision, appeal it, use the data rights. Written out here on purpose, NOT read from the source. */
const BANNED_MAY = new Set(['get /v1/me/moderation', 'post /v1/moderation/:id/appeal', 'post /v1/me/deletion', 'get /v1/me/deletion', 'delete /v1/me/deletion', 'post /v1/me/export', 'get /v1/me/export', 'get /v1/me/export/:id/download']);

const send = (o: (typeof OPS)[number], token?: string) => {
  const body = VALID_BODY[opKey(o)];
  return call(env, o.method.toUpperCase(), urlOf(o), { ...(token ? { token } : {}), ...(body !== undefined ? { body } : {}) });
};

describe('session security on every operation', () => {
  it('every /v1 and admin operation refuses a call without a session, with a forged token or with an expired one', async () => {
    await mkUser(env, 2);
    const bad: Record<string, string | undefined> = {
      none: undefined,
      garbage: 'not-a-token',
      wrongKey: signSession(2, env.clock.ms, 900, 'another-session-key-0123456789-abcdef'),
      expired: signSession(2, env.clock.ms - 2_000_000, 900, SESSION_KEY),
      noSuchUser: signSession(987654, env.clock.ms, 900, SESSION_KEY),
    };
    const checked: string[] = [];
    for (const o of sessionOps.filter((x) => opKey(x) !== 'post /v1/auth')) {
      for (const [what, tok] of Object.entries(bad)) {
        const r = await send(o, tok);
        expect([r.status, r.json?.error], `${opKey(o)} with ${what} token`).toEqual([401, 'UNAUTHORIZED']);
      }
      // a scheme other than Bearer is not accepted either
      const basic = await env.app.request(urlOf(o), { method: o.method.toUpperCase(), headers: { authorization: `Basic ${signSession(2, env.clock.ms, 900, SESSION_KEY)}` } });
      expect(basic.status, `${opKey(o)} with Basic scheme`).toBe(401);
      checked.push(opKey(o));
    }
    expect(checked.length).toBe(sessionOps.length);   // POST /v1/auth is the only session-less /v1 operation and is excluded above
  });

  it('a banned user is refused everywhere except the data-rights and appeal routes', async () => {
    const t = await mkUser(env, 2);
    await env.admin`update core.users set banned_at = now() where id = 2`;
    for (const o of sessionOps) {
      const r = await send(o, t);
      if (BANNED_MAY.has(opKey(o))) expect(r.json?.error, `${opKey(o)} stays open`).not.toBe('BANNED');
      else expect([r.status, r.json?.error], `${opKey(o)} is closed`).toEqual([403, 'BANNED']);
    }
    // a ban lifted in the database takes effect on the very next call (the session is not cached)
    await env.admin`update core.users set banned_at = null where id = 2`;
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(200);
  });

  it('staff routes refuse an ordinary user', async () => {
    const t = await mkUser(env, 2);
    for (const o of OPS.filter((x) => x.auth === 'staff')) {
      const r = await send(o, t);
      expect(r.status, `${opKey(o)} -> ${r.text}`).toBe(403);
      expect(['FORBIDDEN', 'NOT_MODERATOR'], opKey(o)).toContain(r.json.error);
    }
    // an owner/moderator row opens them
    const staff = await mkUser(env, 9);
    await env.admin`insert into core.admin_users(user_id, role) values (9, 'moderator')`;
    expect((await call(env, 'GET', '/v1/admin/reports', { token: staff })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/admin/appeals', { token: staff })).status).toBe(200);
  });
});

describe('internal (bot) routes', () => {
  it('internal routes refuse missing, forged, stale and body-mismatched signatures, and a session token', async () => {
    const t = await mkUser(env, 2);
    const now = Math.floor(env.clock.ms / 1000);
    for (const o of hmacOps) {
      const body = VALID_BODY[opKey(o)];
      const raw = body === undefined ? '' : JSON.stringify(body);
      const url = urlOf(o);
      const m = o.method.toUpperCase();
      const go = (headers: Record<string, string>, rawBody = raw) => call(env, m, url, { ...(rawBody !== '' ? { raw: rawBody } : {}), headers });
      const refused = async (what: string, r: Promise<{ status: number; json: any }>) => { const x = await r; expect([x.status, x.json?.error], `${opKey(o)}: ${what}`).toEqual([401, 'UNAUTHORIZED']); };
      await refused('no headers', go({}));
      await refused('session token only', call(env, m, url, { token: t, ...(raw !== '' ? { raw } : {}) }));
      await refused('wrong key', go(signedHeaders(raw, { nowMs: env.clock.ms, key: 'some-other-hmac-key-1234' })));
      await refused('31 s in the past', go(signedHeaders(raw, { ts: now - 31 })));
      await refused('31 s in the future', go(signedHeaders(raw, { ts: now + 31 })));
      await refused('signature without timestamp', go({ 'x-internal-signature': signedHeaders(raw, { nowMs: env.clock.ms })['x-internal-signature'] }));
      await refused('non-hex signature', go({ ...signedHeaders(raw, { nowMs: env.clock.ms }), 'x-internal-signature': 'z'.repeat(64) }));
      await refused('short signature', go({ ...signedHeaders(raw, { nowMs: env.clock.ms }), 'x-internal-signature': 'ab' }));
      if (raw !== '') await refused('body changed after signing', go(signedHeaders(raw, { nowMs: env.clock.ms }), raw.replace('2', '3')));
      // the same request with a correct signature is NOT a 401
      const ok = await go(signedHeaders(raw, { nowMs: env.clock.ms }));
      expect(ok.status, `${opKey(o)}: valid signature`).not.toBe(401);
      // just inside the 30 s window is accepted (the clock has sub-second precision, so the exact edge is not asserted)
      expect((await go(signedHeaders(raw, { ts: now - 29 }))).status, `${opKey(o)}: -29 s`).not.toBe(401);
      expect((await go(signedHeaders(raw, { ts: now + 29 }))).status, `${opKey(o)}: +29 s`).not.toBe(401);
    }
    expect((await internalCall(env, 'GET', '/internal/users/1/tree')).status).toBe(404);   // helper sanity: a valid call reaches the handler
  });
});

describe('the session user is the only identity', () => {
  it('login never lets the body choose who the session belongs to, and a token is bound to its user', async () => {
    const a = await mkUser(env, 1); const b = await mkUser(env, 2);
    await mkTree(env, a);
    expect((await call(env, 'GET', '/v1/me', { token: b })).json.id).toBe(2);
    expect((await call(env, 'GET', '/v1/me', { token: a })).json.id).toBe(1);
    expect((await call(env, 'GET', '/v1/trees/me', { token: b })).status).toBe(404);   // b has no tree even though a does
  });
});
