import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string;
let treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  treeId = await mkTree(env, owner);
});

const guess = (token: string, body: unknown) => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token, body });
const levelOf = async () => (await env.admin`select level from core.trees where id = ${treeId}`)[0]?.level;
const countGuesses = async () => (await env.admin`select count(*)::int as n from core.guesses where tree_id = ${treeId}`)[0]?.n;

describe('quiz', () => {
  it('serves 10 questions with options and never the correct option', async () => {
    const t = await mkUser(env, 2);
    const r = await call(env, 'GET', `/v1/trees/${treeId}/quiz`, { token: t });
    expect(r.status).toBe(200);
    expect(r.json.questions).toHaveLength(10);
    expect(r.json.questions.map((q: any) => q.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const q of r.json.questions) expect(Object.keys(q).sort()).toEqual(['body', 'emojis', 'id', 'options', 'position']);
    expect(r.text.toLowerCase()).not.toContain('correct');
    expect(r.json.alreadyGuessed).toBe(false);
    expect((await call(env, 'GET', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666/quiz', { token: t })).status).toBe(404);
    expect((await call(env, 'GET', '/v1/trees/xyz/quiz', { token: t })).status).toBe(400);
  });
});

describe('guess', () => {
  it('computes the score on the server and reveals correct answers only after storing', async () => {
    const t = await mkUser(env, 2);
    const answers = [...CORRECT];
    answers[0] = (answers[0]! + 1) % 4;
    answers[5] = (answers[5]! + 1) % 4;
    const r = await guess(t, guessBody(answers, 'Jasur'));
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ score: 8, correctAnswers: CORRECT, level: 'plain', guessCount: 1 });
    const [g] = await env.admin`select score, display_name, guesser_id from core.guesses`;
    expect(g).toMatchObject({ score: 8, display_name: 'Jasur', guesser_id: 2 });
    expect((await call(env, 'GET', `/v1/trees/${treeId}/quiz`, { token: t })).json.alreadyGuessed).toBe(true);
    const ob = await env.admin`select payload from core.outbox where topic = 'guess.submitted.v1'`;
    expect(ob[0]?.payload).toEqual({ treeId, ownerId: 1, guesserId: 2, score: 8 });
  });

  it('scores 10 for all right and 0 for all wrong', async () => {
    const a = await mkUser(env, 2);
    const b = await mkUser(env, 3);
    expect((await guess(a, guessBody(CORRECT))).json.score).toBe(10);
    expect((await guess(b, guessBody(CORRECT.map((c) => (c + 1) % 4)))).json.score).toBe(0);
  });

  it('the client cannot forge a score (extra fields rejected, nothing stored)', async () => {
    const t = await mkUser(env, 2);
    for (const extra of [{ score: 10 }, { correctAnswers: CORRECT }, { guesserId: 5 }, { treeId }]) {
      expect((await guess(t, { ...guessBody(CORRECT.map((c) => (c + 1) % 4)), ...extra })).status).toBe(400);
    }
    expect(await countGuesses()).toBe(0);
    const ok = await guess(t, { ...guessBody(CORRECT.map((c) => (c + 1) % 4)) });
    expect(ok.json.score).toBe(0);
  });

  it('rejects invalid answers arrays and display names', async () => {
    const t = await mkUser(env, 2);
    const bad: unknown[] = [
      { answers: CORRECT.slice(0, 9), displayName: 'A' },
      { answers: [...CORRECT, 0], displayName: 'A' },
      { answers: [], displayName: 'A' },
      { answers: CORRECT.map((c, i) => (i === 3 ? 4 : c)), displayName: 'A' },
      { answers: CORRECT.map((c, i) => (i === 3 ? -1 : c)), displayName: 'A' },
      { answers: CORRECT.map((c, i) => (i === 3 ? 1.5 : c)), displayName: 'A' },
      { answers: CORRECT.map((c, i) => (i === 3 ? '1' : c)), displayName: 'A' },
      { answers: CORRECT.map((c, i) => (i === 3 ? null : c)), displayName: 'A' },
      { answers: 'abc', displayName: 'A' },
      { answers: CORRECT, displayName: '' },
      { answers: CORRECT, displayName: '   ' },
      { answers: CORRECT, displayName: 'x'.repeat(33) },
      { answers: CORRECT },
      { displayName: 'A' },
      [],
      null,
    ];
    for (const b of bad) expect((await guess(t, b)).status).toBe(400);
    expect(await countGuesses()).toBe(0);
    expect((await guess(t, guessBody(CORRECT, 'x'.repeat(32)))).status).toBe(201);
  });

  it('the owner cannot guess their own tree', async () => {
    const r = await guess(owner, guessBody(CORRECT));
    expect(r).toMatchObject({ status: 403, json: { error: 'OWN_TREE' } });
    expect(await countGuesses()).toBe(0);
    expect(await env.admin`select 1 from core.outbox where topic = 'guess.submitted.v1'`).toHaveLength(0);
  });

  it('a second guess by the same user is 409 and keeps the first result', async () => {
    const t = await mkUser(env, 2);
    expect((await guess(t, guessBody(CORRECT, 'Birinchi'))).json.score).toBe(10);
    const second = await guess(t, guessBody(CORRECT.map((c) => (c + 1) % 4), 'Ikkinchi'));
    expect(second).toMatchObject({ status: 409, json: { error: 'ALREADY_GUESSED' } });
    expect(second.text).not.toContain('correctAnswers');
    const rows = await env.admin`select score, display_name from core.guesses`;
    expect(rows).toEqual([expect.objectContaining({ score: 10, display_name: 'Birinchi' })]);
    expect(await env.admin`select 1 from core.outbox where topic = 'guess.submitted.v1'`).toHaveLength(1);
  });

  it('404 for an unknown tree, 400 for a malformed id', async () => {
    const t = await mkUser(env, 2);
    expect((await call(env, 'POST', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666/guess', { token: t, body: guessBody(CORRECT) })).status).toBe(404);
    expect((await call(env, 'POST', '/v1/trees/zzz/guess', { token: t, body: guessBody(CORRECT) })).status).toBe(400);
  });

  it('level follows the distinct-guesser thresholds 3 / 10 / 25', async () => {
    const seen: Record<number, string> = {};
    for (let i = 1; i <= 25; i++) {
      const t = await mkUser(env, 100 + i);
      const r = await guess(t, guessBody(CORRECT, `G${i}`));
      expect(r.status).toBe(201);
      seen[i] = r.json.level;
      expect(await levelOf()).toBe(r.json.level);
    }
    expect([seen[1], seen[2], seen[3], seen[9], seen[10], seen[24], seen[25]]).toEqual(['plain', 'plain', 'silver', 'silver', 'gold', 'gold', 'diamond']);
    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    expect(view.json).toMatchObject({ level: 'diamond', guessCount: 25 });
  });
});

describe('concurrency', () => {
  it('20 parallel guesses by different users give exactly 20 rows and a consistent level', async () => {
    const tokens = await Promise.all(Array.from({ length: 20 }, (_, i) => mkUser(env, 200 + i)));
    const rs = await Promise.all(tokens.map((t, i) => guess(t, guessBody(CORRECT, `P${i}`))));
    expect(rs.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(await countGuesses()).toBe(20);
    expect(await levelOf()).toBe('gold');
    expect(await env.admin`select 1 from core.outbox where topic = 'guess.submitted.v1'`).toHaveLength(20);
    // the guess that crossed each threshold saw the right count
    expect(new Set(rs.map((r) => r.json.guessCount)).size).toBe(20);
  });

  it('level is exact right at the boundary under contention (24 -> 25 guessers)', async () => {
    for (let i = 0; i < 24; i++) await env.admin`insert into core.users (id, first_name) values (${300 + i}, 'x')`;
    for (let i = 0; i < 24; i++) await env.admin`insert into core.guesses (tree_id, guesser_id, display_name, score, answers) values (${treeId}, ${300 + i}, 'x', 5, '[]')`;
    const tokens = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => mkUser(env, 400 + i)));
    await Promise.all(tokens.map((t) => guess(t, guessBody(CORRECT))));
    expect(await countGuesses()).toBe(30);
    expect(await levelOf()).toBe('diamond');
  });

  it('10 parallel identical guesses by one user produce exactly one row', async () => {
    const t = await mkUser(env, 2);
    const rs = await Promise.all(Array.from({ length: 10 }, () => guess(t, guessBody(CORRECT))));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(9);
    expect(await countGuesses()).toBe(1);
    expect(await env.admin`select 1 from core.outbox where topic = 'guess.submitted.v1'`).toHaveLength(1);
  });
});

describe('ornaments and leaderboards', () => {
  it('orders ornaments by score desc then created_at and caps the limit', async () => {
    const scores = [5, 9, 5, 10, 7];
    for (const [i, s] of scores.entries()) {
      const t = await mkUser(env, 10 + i);
      const answers = CORRECT.map((c, k) => (k < s ? c : (c + 1) % 4));
      expect((await guess(t, guessBody(answers, `N${i}`))).json.score).toBe(s);
    }
    const r = await call(env, 'GET', `/v1/trees/${treeId}/ornaments`, { token: owner });
    expect(r.json.ornaments.map((o: any) => o.displayName)).toEqual(['N3', 'N1', 'N4', 'N0', 'N2']); // 10, 9, 7, 5(first), 5(second)
    expect(r.json.ornaments.map((o: any) => o.slot)).toEqual([0, 1, 2, 3, 4]);
    expect(r.text).not.toContain('guesser');
    expect((await call(env, 'GET', `/v1/trees/${treeId}/ornaments?limit=2&offset=1`, { token: owner })).json.ornaments.map((o: any) => o.displayName)).toEqual(['N1', 'N4']);
    expect((await call(env, 'GET', `/v1/trees/${treeId}/ornaments?limit=51`, { token: owner })).status).toBe(400);
    expect((await call(env, 'GET', `/v1/trees/${treeId}/ornaments?offset=-1`, { token: owner })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666/ornaments', { token: owner })).status).toBe(404);
    // the tree view shows the same ornaments
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner })).json.ornaments[0]).toEqual({ id: expect.any(Number), displayName: 'N3', hidden: false, score: 10, slot: 0, photo: expect.stringMatching(new RegExp(`^/v1/trees/${treeId}/avatars/\\d+$`)) });
  });

  it('only the tree owner sees guess ids (tree view, own tree and ornaments list); everybody else gets none', async () => {
    const g = await mkUser(env, 20), other = await mkUser(env, 21);
    expect((await guess(g, guessBody(CORRECT, 'Dilnoza'))).status).toBe(201);
    const [row] = await env.admin`select id from core.guesses where tree_id = ${treeId}`;
    const id = Number(row!.id);
    const views = async (token: string) => [
      (await call(env, 'GET', `/v1/trees/${treeId}`, { token })).json.ornaments,
      (await call(env, 'GET', `/v1/trees/${treeId}/ornaments`, { token })).json.ornaments,
    ];
    for (const o of await views(owner)) expect(o).toEqual([expect.objectContaining({ id, displayName: 'Dilnoza' })]);
    expect((await call(env, 'GET', '/v1/trees/me', { token: owner })).json.ornaments[0].id).toBe(id);
    // the guesser and a stranger never learn the id, not even of their own guess
    for (const token of [g, other]) for (const o of await views(token)) { expect(o[0]).not.toHaveProperty('id'); expect(JSON.stringify(o)).not.toContain(`"id":${id}`); }
    // the id works with the delete and restore routes, and a deleted guess leaves the list
    expect((await call(env, 'DELETE', `/v1/guesses/${id}`, { token: owner })).json).toEqual({ deleted: true });
    expect((await views(owner))[1]).toEqual([]);
    expect((await call(env, 'POST', `/v1/guesses/${id}/restore`, { token: owner })).json).toEqual({ restored: true });
    expect((await views(owner))[1]).toHaveLength(1);
    expect((await call(env, 'DELETE', `/v1/guesses/${id}`, { token: other })).status).toBe(403);
  });

  it('day scope counts only the last 24 h; limit capped and validated', async () => {
    const owner2 = await mkUser(env, 2, 'Second');
    const tree2 = await mkTree(env, owner2, CORRECT, 'Ikkinchi');
    for (let i = 0; i < 3; i++) await guess(await mkUser(env, 50 + i), guessBody(CORRECT)); // tree1: 3
    await call(env, 'POST', `/v1/trees/${tree2}/guess`, { token: await mkUser(env, 60), body: guessBody(CORRECT) }); // tree2: 1
    await env.admin`update core.guesses set created_at = now() - interval '2 days' where tree_id = ${treeId} and guesser_id in (50, 51)`;
    const r = await call(env, 'GET', '/v1/leaderboard?scope=day', { token: owner });
    expect(r.json.entries.map((e: any) => [e.title, e.guessCount, e.rank])).toEqual([['Mening archam', 1, 1], ['Ikkinchi', 1, 2]]);
    expect(r.json.entries).toHaveLength(2);
    expect(r.text).not.toContain('"ownerId"');
    expect((await call(env, 'GET', '/v1/leaderboard?scope=day&limit=51', { token: owner })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/leaderboard?scope=day&limit=1', { token: owner })).json.entries).toHaveLength(1);
    expect((await call(env, 'GET', '/v1/leaderboard?scope=galaxy', { token: owner })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/leaderboard', { token: owner })).status).toBe(400);
  });

  it('region scope needs the caller\'s region and only ranks that region', async () => {
    const a = await mkUser(env, 2, 'Samarqandlik', 'samarqand');
    const b = await mkUser(env, 3, 'Buxorolik', 'buxoro');
    const treeA = await mkTree(env, a, CORRECT, 'SamTree');
    await mkTree(env, b, CORRECT, 'BuxTree');
    await call(env, 'POST', `/v1/trees/${treeA}/guess`, { token: await mkUser(env, 70), body: guessBody(CORRECT) });
    const noRegion = await call(env, 'GET', '/v1/leaderboard?scope=region', { token: owner });
    expect(noRegion).toMatchObject({ status: 409, json: { error: 'REGION_REQUIRED' } });
    const r = await call(env, 'GET', '/v1/leaderboard?scope=region', { token: a });
    expect(r.json.entries.map((e: any) => [e.title, e.guessCount, e.isMe])).toEqual([['SamTree', 1, true]]);
    // owner sets a region through the API and sees their own region only
    await call(env, 'PUT', '/v1/me', { token: b, body: { region: 'buxoro' } });
    expect((await call(env, 'GET', '/v1/leaderboard?scope=region', { token: b })).json.entries.map((e: any) => e.title)).toEqual(['BuxTree']);
  });

  it('friends scope contains the caller, people who guessed their tree and trees they guessed, nobody else', async () => {
    const friend = await mkUser(env, 2, 'Friend');
    const stranger = await mkUser(env, 3, 'Stranger');
    const t2 = await mkTree(env, friend, CORRECT, 'FriendTree');
    await mkTree(env, stranger, CORRECT, 'StrangerTree');
    await call(env, 'POST', `/v1/trees/${t2}/guess`, { token: owner, body: guessBody(CORRECT) }); // owner guessed friend's tree
    const r = await call(env, 'GET', '/v1/leaderboard?scope=friends', { token: owner });
    expect(r.json.entries.map((e: any) => e.title).sort()).toEqual(['FriendTree', 'Mening archam']);
    // and the reverse direction: a user who guessed MY tree is my friend
    const guesser = await mkUser(env, 4, 'Guesser');
    await mkTree(env, guesser, CORRECT, 'GuesserTree');
    await guess(guesser, guessBody(CORRECT));
    const r2 = await call(env, 'GET', '/v1/leaderboard?scope=friends', { token: owner });
    expect(r2.json.entries.map((e: any) => e.title).sort()).toEqual(['FriendTree', 'GuesserTree', 'Mening archam']);
    expect(r2.json.entries[0]).toMatchObject({ rank: 1, guessCount: 1 });
  });
});

describe('soft delete (migration 0013)', () => {
  it('a soft-deleted tree is gone for everyone: 404 on view, quiz and guess; the owner may start a new one', async () => {
    const t = await mkUser(env, 2);
    await env.admin`update core.trees set deleted_at = now() where id = ${treeId}`;
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: t })).status).toBe(404);
    expect((await call(env, 'GET', `/v1/trees/${treeId}/quiz`, { token: t })).status).toBe(404);
    expect((await guess(t, guessBody([...CORRECT], 'Jasur'))).status).toBe(404);
    expect((await call(env, 'GET', '/v1/trees/me', { token: owner })).status).toBe(404);
    expect((await call(env, 'GET', `/v1/trees/${treeId}/ornaments`, { token: t })).status).toBe(404);
  });

  it('a soft-deleted guess neither counts nor blocks the same person from guessing again', async () => {
    const t = await mkUser(env, 2);
    expect((await guess(t, guessBody([...CORRECT], 'Jasur'))).status).toBe(201);
    await env.admin`update core.guesses set deleted_at = now() where tree_id = ${treeId}`;
    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: t });
    expect(view.json.guessCount).toBe(0);
    expect(view.json.ornaments).toHaveLength(0);
    expect((await guess(t, guessBody([...CORRECT], 'Jasur again'))).status).toBe(201);
    expect((await guess(t, guessBody([...CORRECT], 'Jasur third'))).status).toBe(409);
  });
});
