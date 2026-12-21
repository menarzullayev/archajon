import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signSession } from '../src/auth.ts';
import { SESSION_KEY, call, login, makeEnv, reset, type Env } from './helpers.ts';

let env: Env;
let leap = 0;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); env.clock.ms = Date.now() + (++leap) * 3_600_000; }); // far past the 30 s in-memory feed cache of any earlier test

const tokenFor = (id: number) => signSession(id, env.clock.ms, 900, SESSION_KEY);
async function user(id: number, name: string, region: string | null = null): Promise<string> {
  await env.admin`insert into core.users (id, first_name, region) values (${id}, ${name}, ${region}) on conflict (id) do update set first_name = excluded.first_name, region = excluded.region`;
  return tokenFor(id);
}
async function tree(owner: number, o: { visibility?: string; at?: string } = {}): Promise<string> {
  const [r] = await env.admin<{ id: string }[]>`insert into core.trees (owner_id, title, topic, visibility, created_at) values (${owner}, 'Archa', 'friends', ${o.visibility ?? 'link'}, now() - ${o.at ?? '0 seconds'}::interval) returning id`;
  return r!.id;
}
async function users(from: number, to: number): Promise<void> {
  await env.admin`insert into core.users (id, first_name) select g, 'G' || g from generate_series(${from}::int, ${to}::int) g on conflict do nothing`;
}
async function guess(treeId: string, guesser: number, at = '0 seconds'): Promise<void> {
  await env.admin`insert into core.guesses (tree_id, guesser_id, display_name, score, answers, created_at) values (${treeId}, ${guesser}, 'G', 5, '[]'::jsonb, now() - ${at}::interval)`;
}
interface Event { kind: string; name: string | null; region: string | null; count?: number; at: string }
const feed = async (token: string): Promise<Event[]> => ((await call(env, 'GET', '/v1/feed/recent', { token })).json as { events: Event[] }).events;

describe('GET /v1/feed/recent: the live feed of the first screen', () => {
  it('a new public tree comes with the first name, the region code and no ids, usernames or tree ids', async () => {
    const viewer = await user(10, 'Viewer', 'buxoro');
    await user(1, 'Dilnoza', 'samarqand');
    await env.admin`update core.users set username = 'dilnoza_secret' where id = 1`;
    const treeId = await tree(1);
    const events = await feed(viewer);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'tree_created', name: 'Dilnoza', region: 'samarqand' });
    expect(events[0]!.count).toBeUndefined();
    expect(Object.keys(events[0]!).sort()).toEqual(['at', 'kind', 'name', 'region']);
    expect(Number.isNaN(Date.parse(events[0]!.at))).toBe(false);
    const text = JSON.stringify(events);
    expect(text).not.toContain(treeId);
    expect(text).not.toContain('dilnoza_secret');
    expect(text).not.toMatch(/owner|treeId|userId|"id"/);
  });

  it('a synthetic load-test person (9e12+) is in no event: not as a new tree, not as a friends milestone from a synthetic guesser', async () => {
    const viewer = await user(10, 'Viewer', 'buxoro');
    const synth = 9000000000001;
    await user(synth, 'Sintetik', 'toshkent_sh');
    await users(200001, 200005);
    await env.admin`insert into core.users (id, first_name) select g, 'Sintetik' from generate_series(9000000000101::bigint, 9000000000105::bigint) g on conflict do nothing`;
    const synthTree = await tree(synth);
    for (let g = 1; g <= 5; g++) await guess(synthTree, 200000 + g);   // a milestone of the synthetic tree from real guessers: hidden too
    await user(1, 'Dilnoza', 'samarqand');
    const realTree = await tree(1);
    for (let g = 1; g <= 5; g++) await guess(realTree, 9000000000100 + g);   // 5 answers from synthetic guessers: no milestone for the real owner
    const events = await feed(viewer);
    expect(events.map((e) => e.name)).toEqual(['Dilnoza']);
    expect(events.some((e) => e.kind === 'friends_milestone')).toBe(false);
    expect(JSON.stringify(events)).not.toContain('Sintetik');
  });

  it('hidden and non-public people come back with name null (the region stays)', async () => {
    const viewer = await user(10, 'Viewer');
    await user(1, 'Hidden', 'toshkent_sh');
    await env.admin`insert into core.user_settings (user_id, show_name_publicly) values (1, false)`;
    await tree(1);
    await user(2, 'Unlisted', 'samarqand');
    await tree(2, { visibility: 'unlisted' });
    await user(3, 'Closed', 'buxoro');
    await tree(3, { visibility: 'closed' });
    const events = await feed(viewer);
    expect(events).toHaveLength(3);
    expect(events.every((e) => e.kind === 'tree_created' && e.name === null)).toBe(true);
    expect(events.map((e) => e.region).sort()).toEqual(['buxoro', 'samarqand', 'toshkent_sh']);
    const text = JSON.stringify(events);
    for (const name of ['Hidden', 'Unlisted', 'Closed']) expect(text).not.toContain(name);
  });

  it('friends milestones fire at 5, 10, 15, 25 and 40 guesses, newest first, with the owner and region', async () => {
    const viewer = await user(999, 'Viewer');
    await user(1, 'Dilnoza', 'samarqand');
    const treeId = await tree(1, { at: '60 hours' }); // the creation itself is outside the 48 h window
    await users(100, 140);
    for (let i = 1; i <= 40; i++) await guess(treeId, 100 + i, `${45 - i} minutes`);
    const events = await feed(viewer);
    expect(events.map((e) => [e.kind, e.count, e.name, e.region])).toEqual([
      ['friends_milestone', 40, 'Dilnoza', 'samarqand'],
      ['friends_milestone', 25, 'Dilnoza', 'samarqand'],
      ['friends_milestone', 15, 'Dilnoza', 'samarqand'],
      ['friends_milestone', 10, 'Dilnoza', 'samarqand'],
      ['friends_milestone', 5, 'Dilnoza', 'samarqand'],
    ]);
    expect(new Date(events[0]!.at).getTime()).toBeGreaterThan(new Date(events[4]!.at).getTime());
  });

  it('a hidden owner keeps the milestone but loses the name', async () => {
    const viewer = await user(999, 'Viewer');
    await user(1, 'Hidden', 'samarqand');
    await env.admin`insert into core.user_settings (user_id, show_name_publicly) values (1, false)`;
    const treeId = await tree(1, { at: '60 hours' });
    await users(100, 105);
    for (let i = 1; i <= 5; i++) await guess(treeId, 100 + i);
    expect(await feed(viewer)).toEqual([expect.objectContaining({ kind: 'friends_milestone', count: 5, name: null, region: 'samarqand' })]);
  });

  it('only events from the last 48 hours come back', async () => {
    const viewer = await user(999, 'Viewer');
    await user(1, 'Old'); await tree(1, { at: '49 hours' });
    await user(2, 'Fresh'); await tree(2, { at: '47 hours' });
    await user(3, 'OldGuessed'); const oldTree = await tree(3, { at: '72 hours' });
    await users(100, 115);
    for (let i = 1; i <= 5; i++) await guess(oldTree, 100 + i, '49 hours');
    await user(4, 'FreshGuessed'); const freshTree = await tree(4, { at: '72 hours' });
    for (let i = 1; i <= 5; i++) await guess(freshTree, 105 + i, '47 hours');
    const events = await feed(viewer);
    expect(events.map((e) => [e.kind, e.name, e.count])).toEqual(expect.arrayContaining([
      ['tree_created', 'Fresh', undefined], ['friends_milestone', 'FreshGuessed', 5],
    ]));
    expect(events).toHaveLength(2);
  });

  it('returns at most 20 events', async () => {
    const viewer = await user(999, 'Viewer');
    await users(1, 25);
    for (let i = 1; i <= 25; i++) await tree(i);
    const events = await feed(viewer);
    expect(events).toHaveLength(20);
    const times = events.map((e) => new Date(e.at).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('never includes the viewer\'s own events (and the cache still filters per viewer)', async () => {
    const a = await user(1, 'Alice', 'samarqand');
    const b = await user(2, 'Bob', 'buxoro');
    const treeA = await tree(1);
    await users(100, 105);
    for (let i = 1; i <= 5; i++) await guess(treeA, 100 + i);
    await tree(2);
    expect((await feed(a)).map((e) => [e.kind, e.name])).toEqual([['tree_created', 'Bob']]);
    // the second call is served from the same cache: Bob sees Alice's two events, not his own
    expect((await feed(b)).map((e) => [e.kind, e.name]).sort()).toEqual([['friends_milestone', 'Alice'], ['tree_created', 'Alice']]);
  });

  it('the query result is cached for 30 seconds', async () => {
    const viewer = await user(999, 'Viewer');
    await user(1, 'One'); await tree(1);
    expect(await feed(viewer)).toHaveLength(1);
    await user(2, 'Two'); await tree(2);
    expect(await feed(viewer)).toHaveLength(1);
    env.clock.ms += 30_001;
    expect(await feed(viewer)).toHaveLength(2);
  });

  it('a person who has not accepted the terms yet can read the feed', async () => {
    const fresh = await user(50, 'Fresh');
    await user(1, 'Owner'); await tree(1);
    expect((await call(env, 'GET', '/v1/feed/recent', { token: fresh })).status).toBe(200);
  });
});

describe('GET /v1/me: invitedBy', () => {
  it('is null without a referrer', async () => {
    const t = await user(1, 'Dilnoza', 'samarqand');
    expect((await call(env, 'GET', '/v1/me', { token: t })).json.invitedBy).toBeNull();
  });

  it('names the inviter and their tree when the inviter is public', async () => {
    await user(1, 'Dilnoza', 'samarqand');
    const treeId = await tree(1);
    const r = await login(env, { id: 2, first_name: 'Guest' }, `tree_${treeId}`);
    expect((await call(env, 'GET', '/v1/me', { token: r.token })).json.invitedBy).toEqual({ name: 'Dilnoza', treeId });
  });

  it('hides the name of a hidden or non-public inviter but keeps the tree id', async () => {
    await user(1, 'Hidden');
    const treeId = await tree(1);
    await env.admin`insert into core.user_settings (user_id, show_name_publicly) values (1, false)`;
    const hidden = await login(env, { id: 2, first_name: 'Guest' }, `tree_${treeId}`);
    expect((await call(env, 'GET', '/v1/me', { token: hidden.token })).json.invitedBy).toEqual({ name: null, treeId });
    await env.admin`update core.trees set visibility = 'unlisted' where id = ${treeId}`;
    const unlisted = await login(env, { id: 3, first_name: 'Guest2' }, `tree_${treeId}`);
    expect((await call(env, 'GET', '/v1/me', { token: unlisted.token })).json.invitedBy).toEqual({ name: null, treeId });
  });

  it('has no tree id and no name when the inviter\'s tree is gone', async () => {
    await user(1, 'Dilnoza');
    const treeId = await tree(1);
    const r = await login(env, { id: 2, first_name: 'Guest' }, `tree_${treeId}`);
    await env.admin`update core.trees set deleted_at = now() where id = ${treeId}`;
    expect((await call(env, 'GET', '/v1/me', { token: r.token })).json.invitedBy).toEqual({ name: null, treeId: null });
  });
});
