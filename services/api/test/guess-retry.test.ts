// Idea 34: a second attempt on a tree unlocks after the guesser invited 3 people who really played; invitees who did not play do not count.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string; let treeId: string; let guesser: string; let guesserId: number;
const WRONG = CORRECT.map((c) => (c + 1) % 4);
const guess = (answers: number[]) => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: guesser, body: guessBody(answers) });
const quiz = () => call(env, 'GET', `/v1/trees/${treeId}/quiz`, { token: guesser });

beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Owner');
  treeId = await mkTree(env, owner);
  guesser = await mkUser(env, 2, 'Guesser');
  guesserId = 2;
});

/** a person who invited the guesser; `plays` = they really answered a guess (on a tree of their own in the test) or made a tree */
async function invite(n: number, plays: 'guess' | 'tree' | 'none') {
  const id = 100 + n;
  const token = await mkUser(env, id, `Friend${n}`);
  await env.admin`update core.users set referrer_id = ${guesserId} where id = ${id}`;
  if (plays === 'tree') await mkTree(env, token);
  if (plays === 'guess') {
    const other = await mkTree(env, await mkUser(env, 500 + n, `Host${n}`));
    await call(env, 'POST', `/v1/trees/${other}/guess`, { token, body: guessBody(CORRECT) });
  }
}

describe('a second attempt (idea 34)', () => {
  it('locked: the repeat guess is refused as before (409), and the quiz shows 0 of 3', async () => {
    expect((await guess(WRONG)).status).toBe(201);
    expect((await guess(CORRECT)).status).toBe(409);
    const q = await quiz();
    expect(q.json).toMatchObject({ alreadyGuessed: true, retry: { used: false, invites: 0, need: 3, available: false } });
  });

  it('invitees who did not play do not count: 3 sign-ups without a guess or a tree stay locked', async () => {
    await guess(WRONG);
    await invite(1, 'none'); await invite(2, 'none'); await invite(3, 'none');
    expect((await guess(CORRECT)).status).toBe(409);
    expect((await quiz()).json.retry).toMatchObject({ invites: 0, available: false });
  });

  it('three invitees who really played unlock one retry: a better score replaces the first; the retry is used once', async () => {
    await guess(WRONG);
    await invite(1, 'guess'); await invite(2, 'tree'); await invite(3, 'guess');
    expect((await quiz()).json.retry).toMatchObject({ invites: 3, available: true, used: false });
    const r = await guess(CORRECT);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ score: 10 });
    const q = await quiz();
    expect(q.json.retry).toMatchObject({ used: true, available: false });
    expect((await guess(CORRECT)).status).toBe(409);
    const [row] = await env.admin<{ n: number; score: number; retried: boolean }[]>`select count(*)::int as n, max(score)::int as score, bool_or(retried) as retried from core.guesses where tree_id = ${treeId} and guesser_id = ${guesserId} and deleted_at is null`;
    expect(row).toMatchObject({ n: 1, score: 10, retried: true });
  });

  it('a worse retry keeps the first score and the first answers', async () => {
    await guess(CORRECT);
    await invite(1, 'guess'); await invite(2, 'guess'); await invite(3, 'tree');
    const r = await guess(WRONG);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ score: 10 });
    const [row] = await env.admin<{ score: number; answers: number[] }[]>`select score::int as score, answers from core.guesses where tree_id = ${treeId} and guesser_id = ${guesserId} and deleted_at is null`;
    expect(row!.score).toBe(10);
    expect(row!.answers).toEqual(CORRECT);
  });
});
