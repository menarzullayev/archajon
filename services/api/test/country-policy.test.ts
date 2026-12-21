// Country policy in the API gate (G17) and the purchase age (G10), and the owner's admin actions that set them. Negative cases are the point.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { policyRefusal } from '../src/policy.ts';
import { call, makeAdminEnv, mkUser, reset, seedStaff, type AdminRoleName, type Env } from './helpers.ts';

let env: Env; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });

beforeEach(async () => {
  await reset(env);
  tokens = await seedStaff(env);
  await env.admin`insert into core.countries (code, name_en) values ('XA', 'Seed A'), ('XB', 'Seed B'), ('XC', 'Seed C') on conflict do nothing`;
  await env.admin`insert into core.country_policies (country_code, mode) values ('XB', 'limited'), ('XC', 'blocked') on conflict do nothing`;
  await env.admin`insert into core.age_rules (country_code, min_age, purchase_min_age) values ('XA', 13, 18) on conflict do nothing`;
});

/** a person with a declared age band in a country (the gate's inputs); returns the session token */
async function person(id: number, country: string | null, band: string | null): Promise<string> {
  const t = await mkUser(env, id, `P${id}`);
  if (country) await env.admin`update core.users set country_code = ${country}, country_source = 'self' where id = ${id}`;
  if (band === null) await env.admin`update core.users set age_band = null, age_confirmed_at = null where id = ${id}`;
  else await env.admin`update core.users set age_band = ${band}, age_confirmed_at = now() where id = ${id}`;
  return t;
}
const INVOICE = '/v1/invoices';

describe('policyRefusal (the rule, by itself)', () => {
  it('allowed refuses nothing; limited refuses only Stars purchases; blocked refuses everything', () => {
    expect(policyRefusal({ mode: 'allowed', purchaseOk: true }, 'POST', INVOICE)).toBeNull();
    expect(policyRefusal({ mode: 'limited', purchaseOk: true }, 'GET', '/v1/me')).toBeNull();
    expect(policyRefusal({ mode: 'limited', purchaseOk: true }, 'POST', INVOICE)?.code).toBe('COUNTRY_LIMITED');
    expect(policyRefusal({ mode: 'blocked', purchaseOk: true }, 'GET', '/v1/me')?.code).toBe('COUNTRY_BLOCKED');
    expect(policyRefusal({ mode: 'blocked', purchaseOk: true }, 'POST', INVOICE)?.code).toBe('COUNTRY_BLOCKED');
  });
  it('a person under the purchase age cannot start a purchase; a read is never refused for age here', () => {
    expect(policyRefusal({ mode: 'allowed', purchaseOk: false }, 'POST', INVOICE)?.code).toBe('AGE_PURCHASE');
    expect(policyRefusal({ mode: 'allowed', purchaseOk: false }, 'GET', '/v1/me')).toBeNull();
    expect(policyRefusal({ mode: 'allowed', purchaseOk: false }, 'POST', '/v1/letters/12/unlock-invoice')?.code).toBe('AGE_PURCHASE');
  });
});

describe('the gate reads the country', () => {
  it('an allowed country: the purchase route is open (it answers its own validation, not a policy refusal)', async () => {
    const t = await person(301, 'XA', '18plus');
    const r = await call(env, 'POST', INVOICE, { token: t, body: {} });
    expect(r.json.error).not.toMatch(/^(COUNTRY_|AGE_PURCHASE)/);
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(200);
  });
  it('a limited country: reads work, Stars purchases are refused (COUNTRY_LIMITED)', async () => {
    const t = await person(302, 'XB', '18plus');
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(200);
    const r = await call(env, 'POST', INVOICE, { token: t, body: {} });
    expect([r.status, r.json.error]).toEqual([403, 'COUNTRY_LIMITED']);
  });
  it('a blocked country: every gated route is refused (COUNTRY_BLOCKED), reads included', async () => {
    const t = await person(303, 'XC', '18plus');
    expect([(await call(env, 'GET', '/v1/me', { token: t })).status, (await call(env, 'GET', '/v1/me', { token: t })).json.error]).toEqual([403, 'COUNTRY_BLOCKED']);
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).toBe('COUNTRY_BLOCKED');
  });
  it('the purchase age: 16-17 in an allowed country with purchase age 18 is refused AGE_PURCHASE; the reads are fine', async () => {
    const t = await person(304, 'XA', '16_17');
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).toBe('AGE_PURCHASE');
    expect((await call(env, 'GET', '/v1/me', { token: t })).status).toBe(200);
  });
  it('no age declared: the gate says AGE_REQUIRED first, not the purchase age', async () => {
    const t = await person(305, 'XA', null);
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).toBe('AGE_REQUIRED');
  });
  it('no country: the default rule (allowed) applies', async () => {
    const t = await person(306, null, '18plus');
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).not.toMatch(/^COUNTRY_/);
  });
  it('a person who is not logged in is still 401 before any policy', async () => {
    expect((await call(env, 'GET', '/v1/me')).status).toBe(401);
  });
});

describe('the owner sets the policy in the admin panel', () => {
  const act = (role: AdminRoleName, name: string, input: Record<string, unknown>) =>
    call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body: { name, input, reason: 'policy test' } });
  /** medium risk: the first call is prepared, the confirmation token releases it (as the bot does) */
  async function run(role: AdminRoleName, name: string, input: Record<string, unknown>) {
    const first = await act(role, name, input);
    if (first.json?.status === 'pending') return call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body: { confirm: first.json.token } });
    return first;
  }

  it('the owner moves a country to limited; the change is audited and the gate follows at once', async () => {
    const t = await person(311, 'XA', '18plus');
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).not.toMatch(/^COUNTRY_/);
    const r = await run('owner', 'country.policy.set', { country: 'XA', mode: 'limited', note: 'test' });
    expect(r.status).toBe(200);
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).toBe('COUNTRY_LIMITED');
    const audit = await env.admin`select action, target_id from core.audit_log where action = 'admin.country.policy.set' order by id desc limit 1`;
    expect(audit[0]).toEqual({ action: 'admin.country.policy.set', target_id: 'XA' });
  });
  it('a viewer can read the policies but cannot change them (403 FORBIDDEN)', async () => {
    const list = await act('viewer', 'country.policies.list', {});
    expect(list.status).toBe(200);
    expect(list.json.result.policies.map((p: { country: string }) => p.country)).toEqual(['XB', 'XC']);
    const set = await act('viewer', 'country.policy.set', { country: 'XA', mode: 'blocked', note: null });
    expect(set.status).toBe(403);
    const mode = await env.admin`select mode from core.country_policies where country_code = 'XA'`;
    expect(mode).toHaveLength(0);
  });
  it('an unknown mode, an unknown country and a purchase age below the age are refused', async () => {
    expect((await act('owner', 'country.policy.set', { country: 'XA', mode: 'open', note: null })).status).toBe(400);
    expect((await run('owner', 'country.policy.set', { country: 'QQ', mode: 'blocked', note: null })).json.error).toBe('NOT_FOUND');
    expect((await act('owner', 'country.age_rule.set', { country: 'XA', minAge: 16, purchaseMinAge: 13 })).status).toBe(400);
  });
  it('the age rule for a country is set; the purchase gate uses it', async () => {
    const t = await person(312, 'XA', '16_17');
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).toBe('AGE_PURCHASE');
    const r = await run('owner', 'country.age_rule.set', { country: 'XA', minAge: 13, purchaseMinAge: 16 });
    expect(r.status).toBe(200);
    expect((await call(env, 'POST', INVOICE, { token: t, body: {} })).json.error).not.toBe('AGE_PURCHASE');
  });
});
