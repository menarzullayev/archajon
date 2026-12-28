// Idea 49: a second round after 3 friends answered; the links answer the current round; the one-guess-per-person rule stays per tree.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string; let origin: string;
const customRound = (tag: string) => Array.from({ length: 10 }, (_, i) => ({ body: `Savol ${tag}-${i + 1} qanday?`, options: ['a', 'b', 'c', 'd'], correct: i % 4 }));
const guessOn = (tree: string, token: string, answers = CORRECT) => call(env, 'POST', `/v1/trees/${tree}/guess`, { token, body: guessBody(answers) });
const rounds = () => call(env, 'GET', `/v1/trees/${origin}/rounds`, { token: owner });
const newRound = (body: unknown, token = owner) => call(env, 'POST', `/v1/trees/${origin}/rounds`, { token, body });

beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Owner');
  origin = await mkTree(env, owner);
});

/** three friends answer the origin round */
async function threeFriends(from = 2) {
  const tokens: string[] = [];
  for (let i = 0; i < 3; i++) {
    const t = await mkUser(env, from + i, `Friend${from + i}`);
    tokens.push(t);
    expect((await guessOn(origin, t)).status).toBe(201);
  }
  return tokens;
}

describe('a second round (idea 49)', () => {
  it('locked until 3 friends answered the current round', async () => {
    await guessOn(origin, await mkUser(env, 2, 'F2'));
    await guessOn(origin, await mkUser(env, 3, 'F3'));
    const r = await newRound({ questions: customRound('a') });
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ error: 'ROUND_LOCKED' });
  });

  it('after 3 answers: a new round with new questions becomes the current one; the history keeps both rounds', async () => {
    await threeFriends();
    const r = await newRound({ questions: customRound('a') });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ origin, round: 2 });
    const list = await rounds();
    expect(list.json.rounds).toHaveLength(2);
    expect(list.json.rounds[0]).toMatchObject({ round: 2, current: true, guessCount: 0 });
    expect(list.json.rounds[1]).toMatchObject({ round: 1, current: false, guessCount: 3, treeId: origin });
  });

  it('the links to the series answer the current round: the quiz and a guess go to round 2, the first round keeps its answers', async () => {
    await threeFriends();
    const created = await newRound({ questions: customRound('a') });
    const round2 = created.json.treeId as string;
    const late = await mkUser(env, 9, 'Late');
    const quiz = await call(env, 'GET', `/v1/trees/${origin}/quiz`, { token: late });
    expect(quiz.json.treeId).toBe(round2);
    expect(quiz.json.questions).toHaveLength(10);
    expect((await guessOn(origin, late)).status).toBe(201);
    const [r1] = await env.admin<{ n: number }[]>`select count(*)::int as n from core.guesses where tree_id = ${origin} and guesser_id = 9`;
    const [r2] = await env.admin<{ n: number }[]>`select count(*)::int as n from core.guesses where tree_id = ${round2} and guesser_id = 9`;
    expect(r1!.n).toBe(0);
    expect(r2!.n).toBe(1);
  });

  it('a friend who answered round 1 may answer round 2 once (one guess per person per tree still holds)', async () => {
    const [first] = await threeFriends();
    await newRound({ questions: customRound('a') });
    expect((await guessOn(origin, first!)).status).toBe(201);
    expect((await guessOn(origin, first!)).status).toBe(409);
  });

  it('the owner switches the current round back; a round with a used built-in question is refused', async () => {
    await threeFriends();
    await newRound({ questions: customRound('a') });
    const sw = await call(env, 'PUT', `/v1/trees/${origin}/round`, { token: owner, body: { round: 1 } });
    expect(sw.status).toBe(200);
    expect(sw.json).toMatchObject({ treeId: origin, round: 1 });
    const quiz = await call(env, 'GET', `/v1/trees/${origin}/quiz`, { token: await mkUser(env, 9, 'Late') });
    expect(quiz.json.treeId).toBe(origin);
    const reused = await newRound({ questions: [{ questionId: 1, correct: 0 }, ...customRound('b').slice(1)] });
    expect(reused.status).toBe(409);
    expect(reused.json).toMatchObject({ error: 'QUESTIONS_REUSED' });
  });

  it('only the owner starts or switches rounds; an unknown round is 404', async () => {
    await threeFriends();
    const other = await mkUser(env, 8, 'Other');
    expect((await newRound({ questions: customRound('a') }, other)).status).toBe(403);
    expect((await call(env, 'PUT', `/v1/trees/${origin}/round`, { token: owner, body: { round: 7 } })).status).toBe(404);
  });
});

// the side effects of rounds: the trees list and the /start totals count a series once; a friend is one person
describe('a series is one tree for the lists and the totals (idea 49)', () => {
  it('Archalarim lists the series once, with the current round\'s answers; the /start totals count the series once and each friend once', async () => {
    const friends = await threeFriends();
    await newRound({ questions: customRound('a') });
    // the first friend also answers round 2: one person still
    expect((await guessOn(origin, friends[0]!)).status).toBe(201);
    const mine = await call(env, 'GET', '/v1/me/trees', { token: owner });
    expect(mine.json.trees).toHaveLength(1);
    expect(mine.json.trees[0]).toMatchObject({ id: origin, guessCount: 1, current: true });
    const totals = await internalCall(env, 'GET', '/internal/users/1/tree');
    expect(totals.json).toMatchObject({ trees: 1, friends: 3 });
  });
});

// idea 49, start from the app: the question bank of a new round leaves out the built-in questions the series already used
describe('the question bank of a new round (idea 49)', () => {
  it('exceptSeries leaves out the built-in questions the series used; without it the bank is the same as before', async () => {
    const used = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];   // mkTree (the origin) uses questions 1..10
    const bank = await call(env, 'GET', '/v1/questions?topic=friends&lang=uz&limit=30', { token: owner });
    expect(bank.json.questions.some((q: { id: number }) => used.includes(q.id))).toBe(true);
    const fresh = await call(env, 'GET', `/v1/questions?topic=friends&lang=uz&limit=30&exceptSeries=${origin}`, { token: owner });
    expect(fresh.status).toBe(200);
    expect(fresh.json.questions.length).toBeGreaterThan(0);
    expect(fresh.json.questions.some((q: { id: number }) => used.includes(q.id))).toBe(false);
  });
});

// idea 49, the tree ranking: a series is one row, the current round's; the other rounds and an origin with another current round are left out
describe('the tree ranking shows a series once (idea 49)', () => {
  it('effective_tree: the origin and its earlier rounds map to the current round; the current round maps to itself', async () => {
    await threeFriends();
    const created = await newRound({ questions: customRound('a') });
    const round2 = created.json.treeId as string;
    const eff = async (id: string) => (await env.admin<{ e: string }[]>`select core.effective_tree(${id}::uuid)::text as e`)[0]!.e;
    expect(await eff(origin)).toBe(round2);
    expect(await eff(round2)).toBe(round2);
    await call(env, 'PUT', `/v1/trees/${origin}/round`, { token: owner, body: { round: 1 } });
    expect(await eff(round2)).toBe(origin);
    expect(await eff(origin)).toBe(origin);
  });
});
