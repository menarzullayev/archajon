// B3: the social-graph seed (packages/db/seed/0065-social-graph.sql) fills every state value of the tables it covers, and running it twice changes nothing.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeEnv, reset, type Env } from './helpers.ts';

const SEED = readFileSync(new URL('../../../packages/db/seed/0065-social-graph.sql', import.meta.url), 'utf8');
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

describe('social-graph seed', () => {
  it('fills every state value and is idempotent', async () => {
    await reset(env);
    await env.admin.unsafe(SEED);
    await env.admin.unsafe(SEED); // second run: no duplicates, no error

    const count = async (q: string) => Number((await env.admin.unsafe<{ n: number }[]>(`select count(*)::int as n from ${q}`))[0]!.n);
    expect(await count('core.users where id >= 9000000000000')).toBe(10);
    expect(await env.admin`select role, count(*)::int as n from core.team_members group by role order by role`)
      .toEqual([{ role: 'admin', n: 1 }, { role: 'member', n: 2 }, { role: 'owner', n: 1 }]);
    expect(await env.admin`select status, count(*)::int as n from core.friend_requests group by status order by status`)
      .toEqual([{ status: 'accepted', n: 1 }, { status: 'declined', n: 1 }, { status: 'pending', n: 1 }]);
    expect(await env.admin`select source, count(*)::int as n from core.invite_links group by source order by source`)
      .toEqual(['channel', 'group', 'link', 'other', 'qr', 'story'].map((source) => ({ source, n: 1 })));
    // team invites: active, expired, used up
    const inv = await env.admin`select code, (expires_at > now() and used < max_uses) as active from core.team_invites order by code`;
    expect(inv).toEqual([
      { code: 'SINTETIK1', active: true },
      { code: 'SINTETIK2', active: false },
      { code: 'SINTETIK3', active: false },
    ]);
    expect(await count('core.friendships')).toBe(3);
    expect(await count('core.user_blocks')).toBe(1);
    expect(await count("core.trees where kind = 'team'")).toBe(1);
    expect(await count('core.guesses where tree_id = \'00000000-0000-4000-8000-00000009e100\'')).toBe(2);
  });
});
