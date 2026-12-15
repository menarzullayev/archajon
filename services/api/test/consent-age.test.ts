// ARCHA.32: consent (terms/privacy/marketing, versioned, append-only, revocable) and the age gate (under13 stores nothing identifying).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { funnelHash } from '../src/funnel.ts';
import { call, initDataFor, grantGate, makeEnv, mkFreshUser, mkTree, reset, seedQuestions, type Env } from './helpers.ts';

const PEPPER = 'funnel-pepper-0123456789-0123456789-abcdef';
let env: Env;
beforeAll(async () => { env = await makeEnv({ ANON_PEPPER: PEPPER, CONSENT_TERMS_VERSION: '2026-12', CONSENT_PRIVACY_VERSION: '2026-12', CONSENT_MARKETING_VERSION: 'm1' }); });
afterAll(async () => { await env.close(); });
let u: string, other: string;
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate analytics.events`;
  await env.admin`delete from core.deletion_requests`;
  await seedQuestions(env, 30);
  u = await mkFreshUser(env, 1, 'Alisher'); other = await mkFreshUser(env, 2, 'Other');
});
const consent = (token: string | undefined, body: unknown) => call(env, 'POST', '/v1/me/consents', { ...(token ? { token } : {}), body });
const age = (token: string | undefined, band: unknown) => call(env, 'PUT', '/v1/me/age', { ...(token ? { token } : {}), body: { band } });
const state = (token: string) => call(env, 'GET', '/v1/me/consents', { token });
const rows = async (id = 1) => env.admin`select user_id, kind, version, granted, source, document_id from core.user_consents where user_id = ${id} order by id`;

describe('consent', () => {
  it('starts empty: nothing accepted, the required versions come from the server, age unknown', async () => {
    const r = await state(u);
    expect([r.status, r.json]).toEqual([200, { required: { terms: '2026-12', privacy: '2026-12', marketing: 'm1' }, consents: { terms: null, privacy: null, marketing: null }, accepted: false, age: { band: null, allowed: false } }]);
  });

  it('terms + privacy at the required version make accepted=true; marketing alone does not', async () => {
    expect((await consent(u, { kind: 'marketing', version: 'm1', granted: true })).json.created).toBe(true);
    expect((await state(u)).json.accepted).toBe(false);
    expect((await consent(u, { kind: 'terms', version: '2026-12', granted: true })).status).toBe(201);
    expect((await state(u)).json.accepted).toBe(false);
    expect((await consent(u, { kind: 'privacy', version: '2026-12', granted: true })).status).toBe(201);
    const s = (await state(u)).json;
    expect(s.accepted).toBe(true);
    expect(s.consents.terms).toMatchObject({ version: '2026-12', granted: true });
    expect(await rows()).toMatchObject([{ kind: 'marketing', source: 'miniapp' }, { kind: 'terms', version: '2026-12', granted: true }, { kind: 'privacy' }]);
  });

  it('the same decision again writes nothing (created=false, same id); a changed decision appends a row, the log is never edited', async () => {
    const a = await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    const b = await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    expect(b.json).toEqual({ id: a.json.id, created: false });
    expect(await rows()).toHaveLength(1);
    const c = await consent(u, { kind: 'terms', version: '2026-12', granted: false });   // revoke
    expect(c.json.created).toBe(true);
    expect(c.json.id).toBeGreaterThan(a.json.id);
    expect((await state(u)).json.consents.terms).toMatchObject({ granted: false });
    expect((await state(u)).json.accepted).toBe(false);
    const d = await consent(u, { kind: 'terms', version: '2026-12', granted: true });    // and grant again: a third row, history intact
    expect(d.json.created).toBe(true);
    expect((await rows()).map((r) => r.granted)).toEqual([true, false, true]);
  });

  it('a consent given to an OLDER version of the text no longer counts: accepted=false until the required version is accepted', async () => {
    await env.admin`insert into core.user_consents(user_id, kind, version, granted) values (1, 'terms', '2025-01', true), (1, 'privacy', '2025-01', true)`;
    const s = (await state(u)).json;
    expect([s.accepted, s.consents.terms]).toEqual([false, expect.objectContaining({ version: '2025-01', granted: true })]);
    await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    expect((await state(u)).json.accepted).toBe(false);   // privacy is still old
    await consent(u, { kind: 'privacy', version: '2026-12', granted: true });
    expect((await state(u)).json.accepted).toBe(true);
  });

  it('only the version the server requires is accepted: an old or invented one is 409 CONSENT_VERSION_STALE and nothing is stored', async () => {
    for (const version of ['2025-01', 'v1', '2026-12 ', '2026-1']) {
      const r = await consent(u, { kind: 'terms', version, granted: true });
      expect([r.status, r.json], version).toEqual([409, { error: 'CONSENT_VERSION_STALE' }]);
    }
    expect((await consent(u, { kind: 'privacy', version: 'm1', granted: true })).status).toBe(409);   // another kind's version
    expect(await rows()).toHaveLength(0);
  });

  it('links the published legal document of the person\'s language, none when nothing is published', async () => {
    await env.admin`delete from core.legal_documents`;
    await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    expect((await rows())[0]!.document_id).toBeNull();
    const [d] = await env.admin`insert into core.legal_documents(kind, version, lang, url, effective_at) values ('privacy', '2026-12', 'uz', 'https://example.org/privacy-uz', now() - interval '1 day') returning id`;
    await consent(u, { kind: 'privacy', version: '2026-12', granted: true });
    expect((await rows())[1]!.document_id).toBe(d!.id);
    await env.admin`delete from core.user_consents where document_id is not null`;   // cleanup of the FK before deleting the document (admin role; the API role cannot)
    await env.admin`delete from core.legal_documents`;
  });

  it('is per person: another user sees none of it and cannot be written to through a body field', async () => {
    await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    expect((await state(other)).json.consents.terms).toBeNull();
    expect((await consent(other, { kind: 'terms', version: '2026-12', granted: true, userId: 1 })).status).toBe(400);
    expect(await rows(2)).toHaveLength(0);
  });

  it('the API role can append but not rewrite or delete the log (privileges), and parallel identical taps create one row', async () => {
    await consent(u, { kind: 'privacy', version: '2026-12', granted: true });
    await expect(env.core`update core.user_consents set granted = false where user_id = 1`).rejects.toThrow(/permission denied/);
    await expect(env.core`delete from core.user_consents where user_id = 1`).rejects.toThrow(/permission denied/);
    const rs = await Promise.all(Array.from({ length: 10 }, () => consent(u, { kind: 'terms', version: '2026-12', granted: true })));
    expect(new Set(rs.map((r) => r.json.id)).size).toBe(1);
    expect(rs.filter((r) => r.json.created)).toHaveLength(1);
  });

  it('records the funnel event consent_given (anonymised id, kind only) on a new grant, not on a repeat and not on a revoke', async () => {
    await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    await consent(u, { kind: 'terms', version: '2026-12', granted: false });
    const ev = await env.admin`select name, user_hash, props from analytics.events`;
    expect(ev).toEqual([{ name: 'consent_given.v1', user_hash: funnelHash(PEPPER, 1), props: { kind: 'terms' } }]);
  });

  it('needs a session', async () => {
    expect((await consent(undefined, { kind: 'terms', version: '2026-12', granted: true })).status).toBe(401);
    expect((await call(env, 'GET', '/v1/me/consents')).status).toBe(401);
  });
});

describe('age gate', () => {
  it('stores the band once; the same band again is fine, a different one is 409 AGE_ALREADY_SET (no trying bands until one passes)', async () => {
    const r = await age(u, '13_15');
    expect([r.status, r.json]).toEqual([200, { band: '13_15', allowed: true, blocked: false }]);
    expect(await env.admin`select age_band, age_confirmed_at is not null as set from core.users where id = 1`).toEqual([{ age_band: '13_15', set: true }]);
    expect((await age(u, '13_15')).json).toEqual({ band: '13_15', allowed: true, blocked: false });
    for (const band of ['under13', '16_17', '18plus']) {
      const x = await age(u, band);
      expect([x.status, x.json], band).toEqual([409, { error: 'AGE_ALREADY_SET' }]);
    }
    expect((await env.admin`select age_band from core.users where id = 1`)[0]!.age_band).toBe('13_15');
    expect((await state(u)).json.age).toEqual({ band: '13_15', allowed: true });
  });

  it('allowed follows the country rule: with a stricter rule for the person\'s country 13_15 is not allowed, 16_17 is', async () => {
    await env.admin`insert into core.countries(code, name_en) values ('ZZ', 'Testland') on conflict do nothing`;
    await env.admin`insert into core.age_rules(country_code, min_age, purchase_min_age) values ('ZZ', 16, 18) on conflict (country_code) do update set min_age = 16`;
    await env.admin`update core.users set country_code = 'ZZ', country_source = 'self' where id in (1, 2)`;
    expect((await age(u, '13_15')).json).toEqual({ band: '13_15', allowed: false, blocked: false });
    expect((await age(other, '16_17')).json).toEqual({ band: '16_17', allowed: true, blocked: false });
    await env.admin`update core.users set country_code = null, country_source = null where id in (1, 2)`;
    await env.admin`delete from core.age_rules where country_code = 'ZZ'`;
  });

  it('records the funnel event age_band for an allowed band, once', async () => {
    await age(u, '18plus'); await age(u, '18plus');
    expect(await env.admin`select name, props from analytics.events`).toEqual([{ name: 'age_band.v1', props: { band: '18plus' } }]);
  });

  it('under13 stores nothing identifying: names, tree, letters, consents and settings are gone, the row keeps only the id and the band', async () => {
    const guest = await mkFreshUser(env, 3, 'Guest');
    // the API gate (FLOWS-2) closes tree and letter creation until consent + age exist: set the scene with both, then take the age back so under13 can still be declared
    await grantGate(env, 1); await grantGate(env, 3);
    const tree = await mkTree(env, u);
    await call(env, 'POST', `/v1/trees/${tree}/letters`, { token: guest, body: { body: 'happy new year' } });
    await env.admin`update core.users set age_band = null, age_confirmed_at = null where id in (1, 3)`;
    await env.admin`update core.users set username = 'alisher_u', last_name = 'Karimov', region = 'samarqand', referrer_id = 2 where id = 1`;
    await env.admin`insert into core.user_settings(user_id) values (1) on conflict do nothing`;
    await consent(u, { kind: 'terms', version: '2026-12', granted: true });
    await consent(u, { kind: 'marketing', version: 'm1', granted: true });
    await env.admin`truncate analytics.events`;

    const r = await age(u, 'under13');
    expect([r.status, r.json]).toEqual([200, { band: 'under13', allowed: false, blocked: true }]);

    const [row] = await env.admin`select first_name, last_name, username, region, referrer_id, age_band, deleted_at is not null as deleted, sessions_revoked_at is not null as revoked from core.users where id = 1`;
    expect(row).toEqual({ first_name: 'Deleted user', last_name: null, username: null, region: null, referrer_id: 2, age_band: 'under13', deleted: true, revoked: true });
    for (const t of ['core.trees where owner_id', 'core.user_consents where user_id', 'core.user_settings where user_id', 'core.letters where author_id']) {
      expect((await env.admin.unsafe(`select count(*)::int as n from ${t} = 1`))[0]!.n, t).toBe(0);
    }
    expect((await env.admin`select count(*)::int as n from core.letters where tree_id = ${tree}`)[0]!.n).toBe(0);   // the tree went with its letters
    // deleted through the normal path: the outbox tells the other services, the audit log says why, and no funnel event is written for them
    expect((await env.admin`select count(*)::int as n from core.outbox where topic = 'user.deleted.v1' and payload->>'userId' = '1'`)[0]!.n).toBe(1);
    expect((await env.admin`select action from core.audit_log where action = 'age.blocked_under13' and target_id = '1'`)).toHaveLength(1);
    expect(await env.admin`select 1 from analytics.events`).toHaveLength(0);
    // the audit entry carries no name; the old session token is dead; a new login is refused and does not refill the row
    expect(JSON.stringify(await env.admin`select * from core.audit_log where action = 'age.blocked_under13'`)).not.toMatch(/Alisher|Karimov/);
    expect((await call(env, 'GET', '/v1/me', { token: u })).status).toBe(401);
    env.clock.ms += 2000;   // iat has second resolution: a login after the block is a later second
    const login = await call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 1, first_name: 'Alisher', username: 'alisher_u' }) } });
    expect([login.status, login.json]).toEqual([403, { error: 'AGE_RESTRICTED' }]);
    expect(await env.admin`select first_name, username from core.users where id = 1`).toEqual([{ first_name: 'Deleted user', username: null }]);
  });

  it('under13 is final: no other band can be declared afterwards, and a pending deletion request does not stop the wipe', async () => {
    await call(env, 'POST', '/v1/me/deletion', { token: u });   // grace period running
    expect((await age(u, 'under13')).json.blocked).toBe(true);
    expect((await env.admin`select status from core.deletion_requests where user_id = 1`)[0]!.status).toBe('done');
    const v = await env.admin`select core.declare_age(1, '18plus') as r`;
    expect(v[0]!.r).toBe('locked');
  });

  it('refuses an unknown band and extra fields without touching the account', async () => {
    for (const band of ['teen', '', 13, null, undefined]) expect((await age(u, band)).status, String(band)).toBe(400);
    expect((await call(env, 'PUT', '/v1/me/age', { token: u, body: { band: '18plus', userId: 2 } })).status).toBe(400);
    expect((await env.admin`select age_band from core.users where id = 1`)[0]!.age_band).toBeNull();
    expect((await age(undefined, '18plus')).status).toBe(401);
  });

  it('a person cannot touch another person\'s age: the id is always the session user', async () => {
    await age(u, '18plus');
    expect((await env.admin`select age_band from core.users where id = 2`)[0]!.age_band).toBeNull();
  });
});
