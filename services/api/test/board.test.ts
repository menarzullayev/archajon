import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { forgetPlaces } from '../src/routes/leaderboard.ts';

// 0036: category x period boards and the caller's own rank. Definitions: see the comment above periodBoard in routes/leaderboard.ts.
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

const tok: Record<string, string> = {};
const tree: Record<string, string> = {};
const guess = (from: string, to: string) => call(env, 'POST', `/v1/trees/${tree[to]}/guess`, { token: tok[from]!, body: guessBody([...CORRECT]) });
const board = (as: string, query: string) => call(env, 'GET', `/v1/leaderboard?${query}`, { token: tok[as]! });
const ranks = (r: { json: { entries: { treeId: string; rank: number; guessCount: number }[] } }) => r.json.entries.map((e) => [Object.keys(tree).find((k) => tree[k] === e.treeId), e.rank, e.guessCount]);
let giftSeq = 0;
const gift = (sender: string, to: string) => env.admin`insert into core.tree_gifts(id, tree_id, sender_id, gift_id, stars) values (gen_random_uuid(), ${tree[to]!}, ${Number(sender === 'D' ? 4 : sender === 'B' ? 2 : 1)}, 'candy', ${15 + giftSeq++})`;

beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  tok.A = await mkUser(env, 1, 'Ann', 'samarqand'); tok.B = await mkUser(env, 2, 'Bob', 'samarqand'); tok.C = await mkUser(env, 3, 'Cat', 'samarqand');
  tok.D = await mkUser(env, 4, 'Dan'); tok.E = await mkUser(env, 5, 'Eve', 'buxoro');
  for (const k of ['A', 'B', 'C', 'E']) { tree[k] = await mkTree(env, tok[k]!); await env.admin`update core.trees set created_at = now() - ${Number(k.charCodeAt(0))} * interval '1 minute' where id = ${tree[k]!}`; }
  // A: 3 guesses, B: 2, E: 2, C: 1 (a tie between B and E; E's tree is the older one)
  for (const f of ['B', 'C', 'D']) await guess(f, 'A');
  for (const f of ['A', 'C']) await guess(f, 'B');
  for (const f of ['A', 'B']) await guess(f, 'E');
  await guess('A', 'C');
});

describe('points board (live, then cached)', () => {
  it('ties share one rank and the older tree comes first; the answer carries category, period and me', async () => {
    const r = await board('A', 'category=points&period=all');
    expect(r.status).toBe(200);
    expect(ranks(r)).toEqual([['A', 1, 3], ['E', 2, 2], ['B', 2, 2], ['C', 4, 1]]);
    expect(r.json).toMatchObject({ category: 'points', period: 'all', computedAt: null, me: { rank: 1, score: 3, listed: true, treeId: tree.A } });
    expect(r.json.entries[0].isMe).toBe(true);
  });

  it('the cached board gives the same answer, with a computedAt', async () => {
    const live = await board('C', 'category=points&period=all');
    await env.admin`select * from core.refresh_leaderboard()`;
    const cached = await board('C', 'category=points&period=all');
    expect(cached.json.computedAt).not.toBeNull();
    expect(ranks(cached)).toEqual(ranks(live));
    expect(cached.json.me).toEqual(live.json.me);
  });

  it('own rank outside the listed top is still returned (limit 1)', async () => {
    for (const refresh of [false, true]) {
      if (refresh) await env.admin`select * from core.refresh_leaderboard()`;
      const r = await board('C', 'category=points&period=all&limit=1');
      expect(r.json.entries).toHaveLength(1);
      expect(r.json.me).toMatchObject({ rank: 4, score: 1 });
    }
  });

  it('periods: today = 24 h, week = 7 days, all = everything; deleted guesses never count', async () => {
    await env.admin`update core.guesses set created_at = now() - interval '3 days' where tree_id = ${tree.A!} and guesser_id = 2`;
    await env.admin`update core.guesses set created_at = now() - interval '10 days' where tree_id = ${tree.A!} and guesser_id = 3`;
    for (const refresh of [false, true]) {
      if (refresh) await env.admin`select * from core.refresh_leaderboard()`;
      expect((await board('A', 'category=points&period=today')).json.me.score).toBe(1);
      expect((await board('A', 'category=points&period=week')).json.me.score).toBe(2);
      expect((await board('A', 'category=points&period=all')).json.me.score).toBe(3);
    }
    await env.admin`update core.guesses set deleted_at = now() where tree_id = ${tree.A!} and guesser_id = 4`;
    expect((await board('A', 'period=all')).json.me.score).toBe(2);   // `period` alone means points
  });

  it('a user without a ranked score gets rank null; unlisted trees are not ranked', async () => {
    expect((await board('D', 'category=points')).json.me).toEqual({ rank: null, score: 0, treeId: null, title: null, listed: false });
    await call(env, 'PUT', `/v1/trees/${tree.A}/visibility`, { token: tok.A!, body: { visibility: 'unlisted' } });
    const r = await board('A', 'category=points');
    expect(r.json.me).toMatchObject({ rank: null, score: 0, listed: false });
    expect(ranks(r).map((x) => x[0])).not.toContain('A');
  });
});

describe('gifts board', () => {
  it('gifts = received on the tree + sent by the user; refunded gifts and users without a tree do not count', async () => {
    await gift('D', 'A'); await gift('B', 'A'); await gift('B', 'C');
    await env.admin`update core.tree_gifts set deleted_at = now() where tree_id = ${tree.C!}`;   // the gift to C is refunded
    for (const refresh of [false, true]) {
      if (refresh) await env.admin`select * from core.refresh_leaderboard()`;
      const r = await board('A', 'category=gifts&period=all');
      // A received 2; B sent 1 live gift (its other gift was refunded); D has no tree
      expect(ranks(r)).toEqual([['A', 1, 2], ['B', 2, 1]]);
      expect(r.json.me).toMatchObject({ rank: 1, score: 2 });
    }
  });

  it('gifts respect the period', async () => {
    await gift('B', 'A');
    await env.admin`update core.tree_gifts set created_at = now() - interval '2 days'`;
    expect((await board('A', 'category=gifts&period=today')).json.entries).toEqual([]);
    expect((await board('A', 'category=gifts&period=week')).json.me.score).toBe(1);
  });
});

describe('region and friends boards', () => {
  it('region: only the caller\'s region; no region -> 409', async () => {
    expect(ranks(await board('A', 'category=region&period=all')).map((x) => x[0])).toEqual(['A', 'B', 'C']);
    await env.admin`select * from core.refresh_leaderboard()`;
    expect(ranks(await board('A', 'category=region&period=all')).map((x) => x[0])).toEqual(['A', 'B', 'C']);
    expect((await board('E', 'category=region')).json.entries.map((e: { treeId: string }) => e.treeId)).toEqual([tree.E]);
    const r = await board('D', 'category=region');
    expect([r.status, r.json.error]).toEqual([409, 'REGION_REQUIRED']);
  });

  it('friends: people who guessed my tree or whose tree I guessed, with my own rank', async () => {
    const r = await board('C', 'category=friends&period=all');
    // C guessed A and B, A and B guessed C is false for B; A guessed C; so C's friends are A, B and C itself (E is a stranger)
    expect(ranks(r).map((x) => x[0])).toEqual(['A', 'B', 'C']);
    expect(r.json.me).toMatchObject({ rank: 3, score: 1 });
    const small = await board('C', 'category=friends&limit=1');
    expect(small.json.entries).toHaveLength(1);
    expect(small.json.me.rank).toBe(3);
  });

  it('friends scope: answered tells the caller which friend trees they already answered (decision 106)', async () => {
    const r = await board('C', 'scope=friends');
    const by = Object.fromEntries(r.json.entries.map((e: { treeId: string; answered: boolean }) => [Object.keys(tree).find((k) => tree[k] === e.treeId), e.answered]));
    expect(by).toMatchObject({ A: true, B: true, C: false });
  });

  it('friends: an unlisted or closed friend tree is never ranked, whatever the period', async () => {
    await call(env, 'PUT', `/v1/trees/${tree.A}/visibility`, { token: tok.A!, body: { visibility: 'unlisted' } });
    await call(env, 'PUT', `/v1/trees/${tree.B}/visibility`, { token: tok.B!, body: { visibility: 'closed' } });
    for (const period of ['today', 'week', 'all']) {
      const r = await board('C', `category=friends&period=${period}`);
      expect(ranks(r).map((x) => x[0]), period).toEqual(['C']);   // only C's own listed tree is left
    }
  });
});

// decision 38: the night globe. Setup (beforeEach above): samarqand = A 3, B 2, C 1 guesses (3 trees); buxoro = E 2 (1 tree); D has no tree and no region.
describe('night globe: places and the region param', () => {
  beforeEach(() => forgetPlaces(env.core));
  const places = (as: string) => call(env, 'GET', '/v1/leaderboard/places', { token: tok[as]! });

  it('places: per region the listed trees with a score above 0 and their points; me.region is the caller\'s own', async () => {
    const r = await places('D');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ places: [{ region: 'samarqand', trees: 3, score: 6 }, { region: 'buxoro', trees: 1, score: 2 }], me: { region: null } });
    expect((await places('A')).json.me).toEqual({ region: 'samarqand' });
  });

  it('an unlisted tree leaves the places; the aggregate is cached but the answer follows the next call after a forget', async () => {
    await call(env, 'PUT', `/v1/trees/${tree.A}/visibility`, { token: tok.A!, body: { visibility: 'unlisted' } });
    expect((await places('A')).json.places).toEqual([{ region: 'samarqand', trees: 2, score: 3 }, { region: 'buxoro', trees: 1, score: 2 }]);
    await call(env, 'PUT', `/v1/trees/${tree.A}/visibility`, { token: tok.A!, body: { visibility: 'link' } });
    expect((await places('A')).json.places[0]).toEqual({ region: 'samarqand', trees: 2, score: 3 });   // still the cached answer (60 s)
    forgetPlaces(env.core);
    expect((await places('A')).json.places[0]).toEqual({ region: 'samarqand', trees: 3, score: 6 });
  });

  it('region=<code> ranks that region; the caller is not ranked in a region that is not theirs', async () => {
    const other = await board('A', 'category=region&period=all&region=buxoro');
    expect(other.status).toBe(200);
    expect(ranks(other)).toEqual([['E', 1, 2]]);
    expect(other.json.me).toMatchObject({ rank: null, score: 3, treeId: tree.A });
    const own = await board('A', 'category=region&period=all&region=samarqand');
    expect(ranks(own).map((x) => x[0])).toEqual(['A', 'B', 'C']);
    expect(own.json.me).toMatchObject({ rank: 1, score: 3 });
  });

  it('region is only valid with category=region and must be a known region code', async () => {
    for (const q of ['category=points&region=buxoro', 'category=region&region=mars', 'region=buxoro', 'scope=region&region=buxoro']) {
      const r = await board('A', q);
      expect([q, r.status, r.json.error]).toEqual([q, 400, 'INVALID_QUERY']);
    }
  });
});

describe('query rules and compatibility', () => {
  it.each(['', 'scope=day&category=points', 'scope=day&period=week', 'category=nope', 'period=year', 'category=points&limit=0', 'category=points&limit=51'])('%s is rejected', async (q) => {
    const r = await board('A', q);
    expect([r.status, r.json.error]).toEqual([400, 'INVALID_QUERY']);
  });

  it('the legacy `scope` answer is unchanged: no category, period or me', async () => {
    const r = await board('A', 'scope=day');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ scope: 'day' });
    expect(r.json.me).toBeUndefined();
    expect(r.json.category).toBeUndefined();
  });

  it('a late refresh still serves the last cache (computedAt says how old); only an empty cache answers live', async () => {
    // 2026-12-21: at 1M answers the live board took 7-44 s per request, so a stale cache is better than recomputing per request
    await env.admin`select * from core.refresh_leaderboard()`;
    await env.admin`update core.board_rank set computed_at = now() - interval '16 minutes'`;
    const late = await board('A', 'category=points&period=all');
    expect(late.json.computedAt).not.toBeNull();
    expect(Date.now() - new Date(late.json.computedAt).getTime()).toBeGreaterThan(15 * 60_000);
    await env.admin`delete from core.board_rank`;
    expect((await board('A', 'category=points&period=all')).json.computedAt).toBeNull();
  });
});
