import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, initDataFor, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv({}, { limits: { perUser: 5, writesPerUser: 2, authPerIp: 3 } }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await env.admin`delete from core.rate_limit_counters`; });

describe('API rate limits', () => {
  it('a user is limited per window, and the refusal says when to come back', async () => {
    const t = await mkUser(env, 1);
    for (let i = 0; i < 5; i++) expect((await call(env, 'GET', '/v1/me', { token: t })).status, `call ${i + 1}`).toBe(200);
    const r = await env.app.request('/v1/me', { headers: { authorization: `Bearer ${t}` } });
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: 'RATE_LIMITED' });
    expect(r.headers.get('retry-after')).toBe('60');
    const other = await mkUser(env, 2);
    expect((await call(env, 'GET', '/v1/me', { token: other })).status).toBe(200);   // other users are unaffected
  });
  it('writes have a stricter limit than reads', async () => {
    const t = await mkUser(env, 3);
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'ru' } })).status).toBe(200);
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'uz' } })).status).toBe(200);
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'en' } })).json).toEqual({ error: 'RATE_LIMITED' });
  });
  it('login is limited per client address (cf-connecting-ip); calls without an address are not keyed', async () => {
    const body = { initData: initDataFor(env, { id: 9, first_name: 'Z' }) };
    for (let i = 0; i < 3; i++) expect((await call(env, 'POST', '/v1/auth', { body, headers: { 'cf-connecting-ip': '203.0.113.7' } })).status).toBe(200);
    expect((await call(env, 'POST', '/v1/auth', { body, headers: { 'cf-connecting-ip': '203.0.113.7' } })).json).toEqual({ error: 'RATE_LIMITED' });
    expect((await call(env, 'POST', '/v1/auth', { body, headers: { 'cf-connecting-ip': '203.0.113.8' } })).status).toBe(200);
    for (let i = 0; i < 6; i++) expect((await call(env, 'POST', '/v1/auth', { body })).status).toBe(200);
  });
  it('every answer carries the security headers, errors included', async () => {
    for (const r of [await env.app.request('/health'), await env.app.request('/v1/me'), await env.app.request('/nope')]) {
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
      expect(r.headers.get('x-frame-options')).toBe('DENY');
      expect(r.headers.get('referrer-policy')).toBe('no-referrer');
      expect(r.headers.get('strict-transport-security')).toContain('max-age=');
      expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
  });
});
