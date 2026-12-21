// The Qurilmalar seed (packages/db/seeds/sessions.seed.sql): synthetic only, every platform value in both tables, active and revoked sign-ins, idempotent,
// and the database refuses a platform outside the list.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeEnv, reset, type Env } from './helpers.ts';

const SEED = join(fileURLToPath(new URL('../../../packages/db/seeds/sessions.seed.sql', import.meta.url)));
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

describe('the Qurilmalar seed', () => {
  it('fills every platform value of core.user_sessions and core.user_clients, active and revoked sign-ins, synthetic people only', async () => {
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    const want = ['android', 'ios', 'macos', 'other', 'tdesktop', 'web'];
    expect((await env.admin`select distinct platform from core.user_sessions order by platform`).map((r) => r.platform)).toEqual(want);
    expect((await env.admin`select distinct platform from core.user_clients order by platform`).map((r) => r.platform)).toEqual(want);
    expect((await env.admin`select count(*)::int as n from core.user_sessions where revoked_at is null`)[0]!.n).toBeGreaterThan(0);
    expect((await env.admin`select count(*)::int as n from core.user_sessions where revoked_at is not null`)[0]!.n).toBeGreaterThan(0);
    const people = await env.admin<{ id: string }[]>`select id from core.users where first_name like 'Seed Device%'`;
    expect(people).toHaveLength(6);
    for (const p of people) expect(BigInt(p.id) >= 9_000_000_000_000n).toBe(true);
  });
  it('is idempotent: a second run changes nothing', async () => {
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    const snap = async () => JSON.stringify(await env.admin`select (select count(*) from core.user_sessions) s, (select count(*) from core.user_clients) c`);
    const before = await snap();
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    expect(await snap()).toBe(before);
  });
  it('negative: the database refuses a platform outside the list and a session that ends before it starts', async () => {
    await env.admin.unsafe(readFileSync(SEED, 'utf8'));
    await expect(env.admin`update core.user_sessions set platform = 'symbian' where jti = '5e000000-0000-4000-8000-000000000301'`).rejects.toThrow();
    await expect(env.admin`insert into core.user_clients (user_id, platform) values (9000000000301, 'palm') on conflict (user_id) do update set platform = 'palm'`).rejects.toThrow();
    await expect(env.admin`insert into core.user_sessions (jti, user_id, issued_at, expires_at) values (gen_random_uuid(), 9000000000301, now(), now() - interval '1 hour')`).rejects.toThrow();
  });
});
