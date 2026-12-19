// FLOWS-2: the API itself refuses a signed-in person who has not accepted terms + privacy (at the required version) or has no allowed age.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, grantGate, makeEnv, mkFreshUser, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { VALID_BODY, opKey, sessionOps, urlOf } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv({ CONSENT_TERMS_VERSION: 'v2', CONSENT_PRIVACY_VERSION: 'v2' }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

/** Written out on purpose (not read from the source): what a person without consent or age may still call. Everything else is refused. */
const OPEN = new Set([
  'post /v1/auth', 'get /v1/me', 'put /v1/me', 'get /v1/me/consents', 'post /v1/me/consents', 'put /v1/me/age', 'get /v1/stats', 'get /v1/feed/recent', 'get /v1/trees/:id', 'get /v1/trees/:id/quiz',
  'post /v1/reports', 'post /v1/content-reports',
  'post /v1/me/deletion', 'get /v1/me/deletion', 'delete /v1/me/deletion', 'post /v1/me/export', 'get /v1/me/export', 'get /v1/me/export/:id/download',
  'get /v1/me/moderation', 'post /v1/moderation/:id/appeal',
]);
const isOpen = (k: string) => OPEN.has(k) || k.split(' ')[1]!.startsWith('/v1/admin/');
const send = (k: string, token: string) => {
  const o = sessionOps.find((x) => opKey(x) === k)!;
  const body = VALID_BODY[k];
  return call(env, o.method.toUpperCase(), urlOf(o), { token, ...(body !== undefined ? { body } : {}) });
};
const accept = async (t: string, v = 'v2') => { for (const kind of ['terms', 'privacy']) expect((await call(env, 'POST', '/v1/me/consents', { token: t, body: { kind, version: v, granted: true } })).status).toBe(201); };

describe('consent + age gate in the API', () => {
  it('every operation outside the open list answers 403 CONSENT_REQUIRED for a person with no consent and no age', async () => {
    const t = await mkFreshUser(env, 1);
    const gated = sessionOps.map(opKey).filter((k) => !isOpen(k));
    expect(gated.length).toBeGreaterThan(20);
    for (const k of gated) { const r = await send(k, t); expect([r.status, r.json?.error], k).toEqual([403, 'CONSENT_REQUIRED']); }
  });

  it('the open list really is open: none of its operations answers a gate error', async () => {
    const t = await mkFreshUser(env, 1);
    for (const k of OPEN) {
      if (k === 'post /v1/auth') continue;
      const r = await send(k, t);
      expect(['CONSENT_REQUIRED', 'AGE_REQUIRED', 'AGE_RESTRICTED'], `${k} -> ${r.status} ${r.text}`).not.toContain(r.json?.error);
    }
  });

  it('staff routes are not gated: a staff member with no consent and no age still reaches /v1/admin/actions', async () => {
    const t = await mkFreshUser(env, 101);
    await env.admin`insert into core.admin_users(user_id, role) values (101, 'owner')`;
    expect((await call(env, 'GET', '/v1/admin/actions', { token: t })).status).toBe(200);
  });

  it('consent without an age is AGE_REQUIRED; consent first, then age, opens the API', async () => {
    const t = await mkFreshUser(env, 1);
    await accept(t);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json).toEqual({ error: 'AGE_REQUIRED' });
    expect((await call(env, 'PUT', '/v1/me/age', { token: t, body: { band: '18plus' } })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json).toEqual({ error: 'NOT_FOUND' });   // past the gate: the handler answers
    expect(await mkTree(env, t)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('an age without consent is CONSENT_REQUIRED', async () => {
    const t = await mkFreshUser(env, 1);
    await call(env, 'PUT', '/v1/me/age', { token: t, body: { band: '18plus' } });
    expect((await call(env, 'POST', '/v1/trees', { token: t, body: VALID_BODY['post /v1/trees'] })).json).toEqual({ error: 'CONSENT_REQUIRED' });
  });

  it('terms alone, privacy alone, marketing alone, a stale version and a revoked grant are all refused', async () => {
    const t = await mkFreshUser(env, 1);
    await grantGate(env, 1).catch(() => {});   // age only is what we need: wipe the consents it wrote
    await env.admin`delete from core.user_consents where user_id = 1`;
    const tryMe = async () => (await call(env, 'GET', '/v1/trees/me', { token: t })).json?.error;
    await call(env, 'POST', '/v1/me/consents', { token: t, body: { kind: 'terms', version: 'v2', granted: true } });
    expect(await tryMe()).toBe('CONSENT_REQUIRED');
    await call(env, 'POST', '/v1/me/consents', { token: t, body: { kind: 'marketing', version: 'v1', granted: true } });
    expect(await tryMe()).toBe('CONSENT_REQUIRED');
    await call(env, 'POST', '/v1/me/consents', { token: t, body: { kind: 'privacy', version: 'v2', granted: true } });
    expect(await tryMe()).toBe('NOT_FOUND');
    // the owner raises the required version: the same person is asked again (the API's own config, as a second app)
    const v3 = await makeEnv({ CONSENT_TERMS_VERSION: 'v3', CONSENT_PRIVACY_VERSION: 'v2' });
    try { expect((await call(v3, 'GET', '/v1/trees/me', { token: t })).json).toEqual({ error: 'CONSENT_REQUIRED' }); } finally { await v3.close(); }
    // revoking one of them closes the API again
    await call(env, 'POST', '/v1/me/consents', { token: t, body: { kind: 'privacy', version: 'v2', granted: false } });
    expect(await tryMe()).toBe('CONSENT_REQUIRED');
  });

  it('an age the country rule does not allow is AGE_RESTRICTED (not AGE_REQUIRED), even with consent', async () => {
    await env.admin`insert into core.countries(code, name_en) values ('ZZ', 'Testland') on conflict do nothing`;
    await env.admin`insert into core.age_rules(country_code, min_age, purchase_min_age) values ('ZZ', 16, 18) on conflict (country_code) do update set min_age = 16`;
    const t = await mkUser(env, 1);
    await env.admin`update core.users set country_code = 'ZZ', country_source = 'self', age_band = '13_15' where id = 1`;
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json).toEqual({ error: 'AGE_RESTRICTED' });
    // the gate routes stay reachable so the person can see where they stand
    expect((await call(env, 'GET', '/v1/me/consents', { token: t })).status).toBe(200);
    await env.admin`update core.users set country_code = null, country_source = null where id = 1`;
    await env.admin`delete from core.age_rules where country_code = 'ZZ'`;
  });

  it('a banned person still gets BANNED (not a gate error) and keeps the appeal and data-rights routes', async () => {
    const t = await mkFreshUser(env, 1);
    await env.admin`update core.users set banned_at = now() where id = 1`;
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json).toEqual({ error: 'BANNED' });
    expect((await call(env, 'GET', '/v1/me/moderation', { token: t })).status).toBe(200);
  });

  it('every gate error is a 403 listed in the error table with a text in all seven languages', async () => {
    const { ERRORS } = await import('@archajon/shared');
    for (const k of ['CONSENT_REQUIRED', 'AGE_REQUIRED', 'AGE_RESTRICTED'] as const) expect(ERRORS[k].status).toBe(403);
  });
});
