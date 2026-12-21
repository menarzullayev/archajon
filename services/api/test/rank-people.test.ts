// Idea 43 (migration 0102): people are ranked by distinct friends, and one friend brings or earns a point once per owner, however many trees there are.
// The old one-tree index is dropped first, as the migration that allows several trees will do.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, CORRECT, makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
beforeEach(async () => { await env.admin`drop index if exists core.trees_one_personal_per_user`; await reset(env); await seedQuestions(env, 30); });
afterAll(async () => {
  await reset(env);   // also restarts the question ids: later files count on 1..10
  await env.admin`create unique index if not exists trees_one_personal_per_user on core.trees(owner_id) where kind = 'personal' and deleted_at is null`;
  await env.close();
});

const make = async (token: string, topic: string) => (await call(env, 'POST', '/v1/trees', { token, body: { title: topic, topic, questions: CORRECT.map((correct, i) => ({ questionId: i + 1, correct })) } })).json.id as string;
const guess = async (token: string, tree: string) => expect((await call(env, 'POST', `/v1/trees/${tree}/guess`, { token, body: { answers: CORRECT, displayName: 'D' } })).status).toBe(201);
const task = async (user: number, code: string) => (await env.admin<{ n: number }[]>`select core.daily_task_progress(${user}, ${code}, (now() at time zone 'Asia/Tashkent')::date, 'Asia/Tashkent') as n`)[0]!.n;
const marathon = () => env.admin<{ owner_id: number; tree_id: string; score: number }[]>`select owner_id::int, tree_id, score from core.marathon_scores((now() at time zone 'Asia/Tashkent')::date, 'Asia/Tashkent') order by score desc, owner_id`;
type Board = { me: { rank: number | null; score: number; treeId: string | null }; entries: { rank: number; treeId: string; guessCount: number; isMe: boolean }[] };
const board = async (token: string, q: string) => (await call(env, 'GET', `/v1/leaderboard?${q}`, { token })).json as Board;

/** Owner 1 has two trees answered by friends 2, 3 (both trees) and 4 (family only): 3 distinct friends. Owner 5 has one tree with friends 2, 3, 4, 6: 4 friends. */
async function two() {
  const t: Record<number, string> = {};
  for (const id of [1, 2, 3, 4, 5, 6]) t[id] = await mkUser(env, id, `U${id}`, 'samarqand');
  const friends = await make(t[1]!, 'friends'); const family = await make(t[1]!, 'family'); const other = await make(t[5]!, 'friends');
  for (const id of [2, 3]) { await guess(t[id]!, friends); await guess(t[id]!, family); }
  await guess(t[4]!, family);
  for (const id of [2, 3, 4, 6]) await guess(t[id]!, other);
  return { t, friends, family, other };
}

describe('ranking: people by distinct friends', () => {
  it('one row per person on every board, cached and live, with their most-answered tree', async () => {
    const { t, family, other } = await two();
    const want = [{ rank: 1, treeId: other, guessCount: 4 }, { rank: 2, treeId: family, guessCount: 3 }];
    for (const cached of [false, true]) {
      if (cached) await env.admin`select core.refresh_leaderboard()`;
      for (const q of ['period=all', 'period=week', 'period=today', 'category=region', 'scope=day', 'scope=region']) {
        const b = await board(t[1]!, q);
        expect(b.entries.filter((e) => e.guessCount > 0).map(({ rank, treeId, guessCount }) => ({ rank, treeId, guessCount })), `${q}, cached ${cached}`).toEqual(want);
        if (!q.startsWith('scope')) expect(b.me, q).toMatchObject({ rank: 2, score: 3, treeId: family });
      }
    }
  });
  it('the friends board: one row per person, "answered" when any of their trees was answered', async () => {
    const { t, family, other } = await two();
    expect((await board(t[1]!, 'category=friends')).entries).toMatchObject([{ rank: 1, treeId: family, guessCount: 3, isMe: true }]);
    const seen = (await board(t[4]!, 'scope=friends')).entries as (Board['entries'][number] & { answered: boolean })[];
    expect(seen.map((e) => [e.treeId, e.guessCount, e.answered])).toEqual([[other, 4, true], [family, 3, true]]);
  });
  it('an unlisted tree brings nothing', async () => {
    const { t, friends, family } = await two();
    await env.admin`update core.trees set visibility = 'unlisted' where id = ${family}`;
    await env.admin`select core.refresh_leaderboard()`;
    const b = await board(t[1]!, 'period=all');
    expect(b.me).toMatchObject({ score: 2, treeId: friends });
    expect(b.entries.filter((e) => e.isMe)).toHaveLength(1);
  });
  it('a person is one player and one point on the map', async () => {
    const { t } = await two();
    const { forgetPlaces } = await import('../src/routes/leaderboard.ts');
    const { playersReader } = await import('../src/public-stats.ts');
    forgetPlaces(env.core);
    expect(await playersReader(env.admin, () => 0)()).toBe(2);
    expect((await call(env, 'GET', '/v1/leaderboard/places', { token: t[1]! })).json.places).toEqual([{ region: 'samarqand', trees: 2, score: 7 }]);
  });
});

describe('no double rewards', () => {
  it('daily tasks: the owner\'s "friends" and the friend\'s "guesses" count a pair once', async () => {
    await two();
    expect(await task(1, 'friends_guessed_3')).toBe(3);   // 2, 3, 4: not 5 answers
    expect(await task(2, 'guess_3')).toBe(2);             // owners 1 and 5: not 3 trees
    expect(await task(2, 'high_score')).toBe(2);
  });
  it('the second tree answered on another day brings nothing again, for either side', async () => {
    const o = await mkUser(env, 1); const f = await mkUser(env, 2);
    const a = await make(o, 'friends'); const b = await make(o, 'family');
    await guess(f, a);
    await env.admin`update core.guesses set created_at = now() - interval '3 days'`;
    await guess(f, b);
    expect(await task(1, 'friend_guessed')).toBe(0);
    expect(await task(2, 'guess_1')).toBe(0);
    expect(await marathon()).toEqual([]);
  });
  it('deleting a tree and making another does not bring the same friend\'s points back', async () => {
    const o = await mkUser(env, 1); const f = await mkUser(env, 2);
    const a = await make(o, 'friends'); await guess(f, a);
    await env.admin`update core.guesses set created_at = now() - interval '3 days'`;
    expect((await call(env, 'DELETE', `/v1/trees/${a}`, { token: o })).status).toBe(200);
    await guess(f, await make(o, 'friends'));
    expect(await task(1, 'friend_guessed')).toBe(0);
    expect(await marathon()).toEqual([]);
  });
  it('the marathon has one row per person, with distinct friends, and closing it pays each person once', async () => {
    const { other, friends } = await two();
    // friends 2 and 3 answered the friends tree first, 4 the family tree
    expect(await marathon()).toEqual([{ owner_id: 5, tree_id: other, score: 4 }, { owner_id: 1, tree_id: friends, score: 3 }]);
    await env.admin`update core.guesses set created_at = created_at - interval '1 day'`;
    await env.admin`select core.close_marathons(3)`;
    const r = await env.admin<{ user_id: number; score: number }[]>`select r.user_id::int, r.score from core.marathon_results r join core.marathons m on m.id = r.marathon_id where m.kind = 'guesses' order by r.rank`;
    expect(r).toEqual([{ user_id: 5, score: 4 }, { user_id: 1, score: 3 }]);
  });
  it('the inviter is paid for the friend\'s first tree only, and the friend is one person in the referral numbers', async () => {
    await mkUser(env, 1); const f = await mkUser(env, 2);
    await env.admin`update core.users set referrer_id = 1 where id = 2`;
    await make(f, 'friends'); await make(f, 'family');
    const [s] = await env.admin<{ s: { joined: number; treeLevels: { plain: number } } }[]>`select core.referral_stats(1) as s`;
    expect(s!.s).toMatchObject({ joined: 1, treeLevels: { plain: 1 } });
  });
});
