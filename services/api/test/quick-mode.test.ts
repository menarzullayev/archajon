// Idea 1, quick mode (migration 0104): a quick tree has 8 "this or that" questions with two options; scores show the true total
// and the high-score line is 70 % of the questions, rounded up (6 of 8).
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signGuestToken, verifyGuestToken } from '../src/guest-token.ts';
import { call, CORRECT, makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

const KEY = randomBytes(32);
let env: Env;
let quickIds: number[];
beforeAll(async () => { env = await makeEnv({ GUEST_TOKEN_KEY: KEY.toString('base64') }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  quickIds = [];
  for (let i = 1; i <= 10; i++) {
    const [r] = await env.admin<{ id: number }[]>`insert into core.questions (topic, lang, body, options, emojis)
      values ('quick', 'uz', ${`{name} tanlovi ${i}?`}, ${env.admin.json(['Choy', 'Kofe'])}, ${env.admin.json(['🍵', '☕'])}) returning id`;
    quickIds.push(r!.id);
  }
});

const QUICK = [0, 1, 1, 0, 1, 0, 0, 1];
const makeQuick = (token: string, ids = quickIds.slice(0, 8), correct = QUICK) =>
  call(env, 'POST', '/v1/trees', { token, body: { title: 'Tez', topic: 'quick', questions: ids.map((questionId, i) => ({ questionId, correct: correct[i]! })) } });
const answer = (token: string, tree: string, answers: number[]) => call(env, 'POST', `/v1/trees/${tree}/guess`, { token, body: { answers, displayName: 'D' } });
const task = async (user: number, code: string) => (await env.admin<{ n: number }[]>`select core.daily_task_progress(${user}, ${code}, (now() at time zone 'Asia/Tashkent')::date, 'Asia/Tashkent') as n`)[0]!.n;
/** QUICK with the first `wrong` answers flipped. */
const withWrong = (wrong: number) => QUICK.map((c, i) => (i < wrong ? 1 - c : c));

describe('making a quick tree', () => {
  it('8 quick questions make a quick tree next to a classic one; its quiz has two options and the emojis', async () => {
    const t = await mkUser(env, 1, 'Aziz'); const f = await mkUser(env, 2);
    const classic = await call(env, 'POST', '/v1/trees', { token: t, body: { title: 'A', topic: 'friends', questions: CORRECT.map((correct, i) => ({ questionId: i + 1, correct })) } });
    expect(classic.status).toBe(201);
    const r = await makeQuick(t);
    expect(r.status).toBe(201);
    const quiz = (await call(env, 'GET', `/v1/trees/${r.json.id}/quiz`, { token: f })).json;
    expect(quiz.questions).toHaveLength(8);
    expect(quiz.questions[0]).toMatchObject({ body: 'Aziz tanlovi 1?', options: ['Choy', 'Kofe'], emojis: ['🍵', '☕'] });
  });
  it('negative: 10 questions, a classic question, a custom question, or a correct option past the second are refused', async () => {
    const t = await mkUser(env, 1);
    expect((await makeQuick(t, quickIds, [...QUICK, 0, 1])).status).toBe(400);
    expect((await makeQuick(t, [...quickIds.slice(0, 7), 1])).status).toBe(400);
    expect((await call(env, 'POST', '/v1/trees', { token: t, body: { title: 'Tez', topic: 'quick', questions: [...quickIds.slice(0, 7).map((questionId) => ({ questionId, correct: 0 })), { body: 'O\'zim yozdim?', options: ['a', 'b', 'c', 'd'], correct: 0 }] } })).status).toBe(400);
    expect((await makeQuick(t, quickIds.slice(0, 8), [2, 0, 0, 0, 0, 0, 0, 0])).status).toBe(400);
    expect((await env.admin`select 1 from core.trees`).length).toBe(0);
  });
  it('negative: a classic tree cannot take quick questions, and 8 questions do not make a classic tree', async () => {
    const t = await mkUser(env, 1);
    const ids = [...quickIds.slice(0, 1), 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect((await call(env, 'POST', '/v1/trees', { token: t, body: { title: 'A', topic: 'friends', questions: ids.map((questionId) => ({ questionId, correct: 0 })) } })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/trees', { token: t, body: { title: 'A', topic: 'friends', questions: CORRECT.slice(0, 8).map((correct, i) => ({ questionId: i + 1, correct })) } })).status).toBe(400);
  });
  it('the question bank: "quick" gives quick questions only, mixed and the other topics never do', async () => {
    const t = await mkUser(env, 1);
    const quick = (await call(env, 'GET', '/v1/questions?topic=quick&limit=50', { token: t })).json.questions as { options: string[] }[];
    expect(quick.length).toBe(10);
    expect(quick.every((q) => q.options.length === 2)).toBe(true);
    for (const topic of ['mixed', 'own']) {
      const qs = (await call(env, 'GET', `/v1/questions?topic=${topic}&limit=50`, { token: t })).json.questions as { options: string[] }[];
      expect(qs.length, topic).toBe(30);
      expect(qs.every((q) => q.options.length === 4), topic).toBe(true);
    }
  });
});

describe('answering a quick tree', () => {
  it('scores out of 8, and the owner\'s summary and inbox say the true total', async () => {
    const t = await mkUser(env, 1); const f = await mkUser(env, 2);
    const tree = (await makeQuick(t)).json.id as string;
    const r = await answer(f, tree, withWrong(1));
    expect(r.status).toBe(201);
    expect(r.json.score).toBe(7);
    const { internalCall } = await import('./matrix.ts');
    expect((await internalCall(env, 'GET', '/internal/users/1/tree')).json.top).toEqual({ name: 'D', score: 7, total: 8 });
    const items = (await call(env, 'GET', '/v1/me/notifications', { token: t })).json.items as { kind: string; score?: number; total?: number }[];
    expect(items.find((i) => i.kind === 'friend_guessed')).toMatchObject({ score: 7, total: 8 });
  });
  it('negative: 10 answers, 7 answers, or an answer past the second option are refused and store nothing', async () => {
    const t = await mkUser(env, 1); const f = await mkUser(env, 2);
    const tree = (await makeQuick(t)).json.id as string;
    expect((await answer(f, tree, [...QUICK, 0, 0])).status).toBe(400);
    expect((await answer(f, tree, QUICK.slice(0, 7))).status).toBe(400);
    expect((await answer(f, tree, [2, ...QUICK.slice(1)])).status).toBe(400);
    expect((await env.admin`select 1 from core.guesses`).length).toBe(0);
  });
  it('negative: 8 answers on a classic tree are refused', async () => {
    const t = await mkUser(env, 1); const f = await mkUser(env, 2);
    const tree = (await call(env, 'POST', '/v1/trees', { token: t, body: { title: 'A', topic: 'friends', questions: CORRECT.map((correct, i) => ({ questionId: i + 1, correct })) } })).json.id as string;
    expect((await answer(f, tree, CORRECT.slice(0, 8))).status).toBe(400);
  });
});

describe('the high-score line is 70 % of the questions (6 of 8, 7 of 10)', () => {
  it('6 of 8 counts, 5 of 8 does not', async () => {
    const o1 = await mkUser(env, 1); const o2 = await mkUser(env, 3); const f = await mkUser(env, 2);
    await answer(f, (await makeQuick(o1)).json.id, withWrong(2));   // 6/8
    expect(await task(2, 'high_score')).toBe(1);
    await answer(f, (await makeQuick(o2)).json.id, withWrong(3));   // 5/8
    expect(await task(2, 'high_score')).toBe(1);
    expect((await env.admin<{ l: number }[]>`select core.high_score_line(10) as l`)[0]!.l).toBe(7);
  });
  it('a quick and a classic tree of one owner, both answered well, earn the task and the guess once', async () => {
    const o = await mkUser(env, 1); const f = await mkUser(env, 2);
    const classic = (await call(env, 'POST', '/v1/trees', { token: o, body: { title: 'A', topic: 'friends', questions: CORRECT.map((correct, i) => ({ questionId: i + 1, correct })) } })).json.id as string;
    await answer(f, classic, CORRECT);
    await answer(f, (await makeQuick(o)).json.id, QUICK);
    expect(await task(2, 'high_score')).toBe(1);
    expect(await task(2, 'guess_1')).toBe(1);
    expect(await task(1, 'friend_guessed')).toBe(1);
  });
});

describe('browser play on a quick tree', () => {
  it('8 answers score and come back from the token as 8; an old 10-answer token still reads as 10', async () => {
    const t = await mkUser(env, 1);
    const tree = (await makeQuick(t)).json.id as string;
    const IP = { 'cf-connecting-ip': '198.51.100.9' };
    const q = (await call(env, 'GET', `/v1/guest/trees/${tree}`, { headers: IP })).json;
    expect(q.questions[0]).toMatchObject({ options: ['Choy', 'Kofe'], emojis: ['🍵', '☕'] });
    const s = await call(env, 'POST', `/v1/guest/trees/${tree}/score`, { headers: IP, body: { answers: QUICK } });
    expect(s.status).toBe(200);
    expect(s.json.score).toBe(8);
    const now = Math.floor(Date.now() / 1000);
    expect(verifyGuestToken(KEY, s.json.token, now)!.answers).toEqual(QUICK);
    expect(verifyGuestToken(KEY, signGuestToken(KEY, tree, CORRECT, now), now)!.answers).toEqual(CORRECT);
    expect((await call(env, 'POST', `/v1/guest/trees/${tree}/score`, { headers: IP, body: { answers: CORRECT } })).status).toBe(400);
  });
});
