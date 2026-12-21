// The country policy seed (packages/db/seeds/policy.seed.sql): synthetic only, every mode present, idempotent, and the gate answers each mode.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeEnv, reset, type Env } from './helpers.ts';

const SEED = join(fileURLToPath(new URL('../../../packages/db/seeds/policy.seed.sql', import.meta.url)));
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

describe('the country policy seed', () => {
  it('fills every mode of core.country_policies and an age rule, with synthetic codes and people only', async () => {
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    const modes = (await env.admin`select distinct mode from core.country_policies order by mode`).map((r) => r.mode);
    expect(modes).toEqual(['allowed', 'blocked', 'limited']);
    expect((await env.admin`select count(*)::int as n from core.age_rules where country_code = 'XB'`)[0]!.n).toBe(1);
    const codes = (await env.admin`select code from core.countries where code like 'X%'`).map((r) => r.code);
    expect(codes.sort()).toEqual(['XA', 'XB', 'XC']);
    const users = await env.admin<{ id: string }[]>`select id from core.users where first_name like 'Seed Policy%'`;
    expect(users).toHaveLength(3);
    for (const u of users) expect(BigInt(u.id) >= 9_000_000_000_000n).toBe(true);
  });
  it('is idempotent: a second run changes nothing', async () => {
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    const snap = async () => JSON.stringify(await env.admin`select (select count(*) from core.country_policies) p, (select count(*) from core.age_rules) a, (select count(*) from core.countries where code like 'X%') c`);
    const before = await snap();
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    expect(await snap()).toBe(before);
  });
  it('negative: the database refuses a mode outside the list and a note over 300 characters', async () => {
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    await expect(env.admin`insert into core.country_policies (country_code, mode) values ('XA', 'open')`).rejects.toThrow();
    await expect(env.admin`update core.country_policies set note = ${'n'.repeat(301)} where country_code = 'XA'`).rejects.toThrow();
  });
});
