// Idea 37 "Do'stlarim archalari": played trees and named answerers; anonymous answers never show, closed trees never show.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, CORRECT, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env; let me: string; let friend: string; let anon: string; let myTree: string; let friendTree: string;
beforeAll(async () => { env = await makeEnv({}); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env);
  me = await mkUser(env, 1, 'Me');
  friend = await mkUser(env, 2, 'Friend');
  anon = await mkUser(env, 3, 'Hidden');
  myTree = await mkTree(env, me);
  friendTree = await mkTree(env, friend, CORRECT, 'Friend archa');
});

describe('friends trees (idea 37)', () => {
  it('a person sees the trees they answered and the named people who answered theirs', async () => {
    await call(env, 'POST', `/v1/trees/${friendTree}/guess`, { token: me, body: { answers: CORRECT, displayName: 'Me' } });
    await call(env, 'POST', `/v1/trees/${myTree}/guess`, { token: friend, body: { answers: CORRECT, displayName: 'Friendly' } });
    const mine = await call(env, 'GET', '/v1/me/friends-trees', { token: me });
    expect(mine.status).toBe(200);
    expect(mine.json.played).toEqual([expect.objectContaining({ treeId: friendTree, title: 'Friend archa', myScore: 10 })]);
    expect(mine.json.answeredMe).toEqual([{ name: 'Friendly', score: 10, treeId: friendTree }]);
    const theirs = await call(env, 'GET', '/v1/me/friends-trees', { token: friend });
    expect(theirs.json.answeredMe).toEqual([{ name: 'Me', score: 10, treeId: myTree }]);   // the answerer's own open tree
  });
  it('an anonymous answer never appears, and a closed tree of the answerer is not linked', async () => {
    await call(env, 'POST', `/v1/trees/${myTree}/guess`, { token: anon, body: { answers: CORRECT, hideName: true } });
    expect((await call(env, 'GET', '/v1/me/friends-trees', { token: me })).json.answeredMe).toEqual([]);
    await call(env, 'POST', `/v1/trees/${myTree}/guess`, { token: friend, body: { answers: CORRECT, displayName: 'Friendly' } });
    await env.admin`update core.trees set visibility = 'closed' where id = ${friendTree}`;
    const r = await call(env, 'GET', '/v1/me/friends-trees', { token: me });
    expect(r.json.answeredMe).toEqual([{ name: 'Friendly', score: 10, treeId: null }]);
    expect(JSON.stringify(r.json)).not.toContain('Hidden');
  });
});
