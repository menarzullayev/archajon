import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkFreshUser, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';
import { LEVEL_THRESHOLDS, levelFor, nextLevelFor } from '../src/domain.ts';

// Decision 56: the Mini App reports how many questions of the unfinished tree are answered; the bot's status call returns it.
// Decision 58: the bot's own-tree summary names the best guesser (as shown on the tree) and the friends left to the next level.
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

const put = (token: string | undefined, body: unknown) => call(env, 'PUT', '/v1/me/draft-progress', { ...(token ? { token } : {}), body });
const status = async (id: number) => (await internalCall(env, 'GET', `/internal/users/${id}/status`)).json;

describe('decision 56: PUT /v1/me/draft-progress', () => {
  it('stores the number, the internal status returns it, a newer number replaces it; 0 and 10 are allowed', async () => {
    const token = await mkUser(env, 1, 'Ali');
    expect((await status(1)).draftAnswered).toBeNull();
    const r = await put(token, { answered: 4 });
    expect([r.status, r.json]).toEqual([200, { ok: true }]);
    expect(await status(1)).toMatchObject({ exists: true, draftAnswered: 4 });
    expect((await put(token, { answered: 7 })).status).toBe(200);
    expect((await status(1)).draftAnswered).toBe(7);
    for (const n of [0, 10]) { expect((await put(token, { answered: n })).status, String(n)).toBe(200); expect((await status(1)).draftAnswered).toBe(n); }
  });
  it('a person who is not in the database yet is still answered "unknown" (no account is created by asking)', async () => {
    expect(await status(999)).toEqual({ exists: false, banned: false, language: null, notificationsOn: true, timezone: null, draftAnswered: null });
  });
  it('needs a session (401) and refuses a bad body: out of bounds, not a whole number, wrong type, extra field, empty (400)', async () => {
    expect((await put(undefined, { answered: 3 })).status).toBe(401);
    expect((await call(env, 'PUT', '/v1/me/draft-progress', { token: 'x.y.z', body: { answered: 3 } })).status).toBe(401);
    const token = await mkUser(env, 2, 'Vali');
    for (const body of [{ answered: -1 }, { answered: 11 }, { answered: 100 }, { answered: 2.5 }, { answered: '3' }, { answered: null }, { answered: 3, extra: 1 }, { }, [], 'x']) {
      expect((await put(token, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call(env, 'PUT', '/v1/me/draft-progress', { token, raw: '{nope' })).status).toBe(400);
    expect((await status(2)).draftAnswered).toBeNull();   // nothing was stored by the refused calls
  });
  it('is closed to a person who has not accepted the terms yet (the same gate as every write)', async () => {
    const token = await mkFreshUser(env, 3, 'Fresh');
    expect((await put(token, { answered: 3 })).status).toBe(403);
    expect((await status(3)).draftAnswered).toBeNull();
  });
  it('one person cannot write another person\'s number: the session decides whose row it is', async () => {
    const a = await mkUser(env, 4, 'A'); await mkUser(env, 5, 'B');
    await put(a, { answered: 6 });
    expect([(await status(4)).draftAnswered, (await status(5)).draftAnswered]).toEqual([6, null]);
  });
  it('a person who already has a tree has no draft: the number is not stored; creating the tree clears the stored one', async () => {
    const token = await mkUser(env, 6, 'Owner');
    await put(token, { answered: 9 });
    expect((await status(6)).draftAnswered).toBe(9);
    await mkTree(env, token);
    expect((await status(6)).draftAnswered).toBeNull();
    expect((await put(token, { answered: 5 })).status).toBe(200);   // answered politely, stored nowhere
    expect((await status(6)).draftAnswered).toBeNull();
    // a deleted tree is a person without a tree again: the number can be stored once more
    await call(env, 'DELETE', `/v1/trees/${(await call(env, 'GET', '/v1/trees/me', { token })).json.id}`, { token });
    await put(token, { answered: 2 });
    expect((await status(6)).draftAnswered).toBe(2);
  });
  it('the bot trusts the number for 30 days only', async () => {
    const token = await mkUser(env, 7, 'Old');
    await put(token, { answered: 5 });
    await env.admin`update core.users set draft_answered_at = now() - interval '29 days' where id = 7`;
    expect((await status(7)).draftAnswered).toBe(5);
    await env.admin`update core.users set draft_answered_at = now() - interval '31 days' where id = 7`;
    expect((await status(7)).draftAnswered).toBeNull();
  });
  it('the database refuses a number outside 0..10 even from a buggy writer', async () => {
    await mkUser(env, 8, 'Db');
    await expect(env.admin`update core.users set draft_answered = 11 where id = 8`).rejects.toThrow();
    await expect(env.admin`update core.users set draft_answered = -1 where id = 8`).rejects.toThrow();
  });
});

describe('decision 58: the own-tree summary for the bot (best guesser, next level)', () => {
  const guess = async (_owner: string, treeId: string, id: number, name: string | null, correct: number, hide = false) => {
    const token = await mkUser(env, id, `User${id}`);
    // the first `correct` answers are right: the score is exactly `correct`
    const answers = CORRECT.map((c, i) => (i < correct ? c : (c + 1) % 4));
    const body = hide ? { answers, hideName: true } : guessBody(answers, name!);
    expect((await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token, body })).status).toBe(201);
  };
  const summary = async (id: number) => (await internalCall(env, 'GET', `/internal/users/${id}/tree`)).json;

  it('no guesses: no best guesser, the first level is 3 friends away', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    expect(await summary(1)).toEqual({ treeId, title: 'Mening archam', guessCount: 0, ownerId: 1, ownerName: null, top: null, next: { level: 'silver', left: 3 }, trees: 1, friends: 0 });
  });
  it('the best score wins, the earlier guess wins a tie (the same first slot the owner sees on the tree); the name is the one shown on the tree', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    await guess(owner, treeId, 2, 'Jasur', 6);
    await guess(owner, treeId, 3, 'Dilnoza', 9);
    await guess(owner, treeId, 4, 'Late', 9);   // ties Dilnoza, came later
    const s = await summary(1);
    expect(s).toMatchObject({ guessCount: 3, top: { name: 'Dilnoza', score: 9 }, next: { level: 'gold', left: 7 } });
    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    expect(view.json.ornaments[0]).toMatchObject({ displayName: s.top.name, score: s.top.score, slot: 0 });   // what the tree shows first is what the bot says
  });
  it('a hidden name is null, never the typed name or the stored placeholder; a deleted guess is not counted', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    await guess(owner, treeId, 2, 'Visible', 5);
    await guess(owner, treeId, 3, null, 10, true);
    expect((await summary(1)).top).toEqual({ name: null, score: 10, total: 10 });
    expect(JSON.stringify(await summary(1))).not.toMatch(/Anonim|User3/);
    await env.admin`update core.guesses set deleted_at = now() where guesser_id = 3`;
    expect(await summary(1)).toMatchObject({ guessCount: 1, top: { name: 'Visible', score: 5 } });
  });
  it('the summary carries nothing else about a guesser: no id, no answers, no time (keys are exactly the known ones)', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    await guess(owner, treeId, 2, 'Jasur', 7);
    const s = await summary(1);
    expect(Object.keys(s).sort()).toEqual(['friends', 'guessCount', 'next', 'ownerId', 'ownerName', 'title', 'top', 'treeId', 'trees']);
    expect(Object.keys(s.top).sort()).toEqual(['name', 'score', 'total']);
  });
  it('the other tree route (by id, for deep links) does NOT carry the best guesser', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    await guess(owner, treeId, 2, 'Jasur', 7);
    const r = (await internalCall(env, 'GET', `/internal/trees/${treeId}`)).json;
    expect(r).not.toHaveProperty('top');
    expect(r).not.toHaveProperty('next');
  });
  it('the signature is still required, and an unknown person is 404', async () => {
    expect((await call(env, 'GET', '/internal/users/1/tree')).status).toBe(401);
    expect((await internalCall(env, 'GET', '/internal/users/12345/tree')).status).toBe(404);
  });
});

describe('decision 58: nextLevelFor follows the level thresholds', () => {
  it('silver at 3, gold at 10, diamond at 25: the friends left and the level that comes; null at the top; always consistent with levelFor', () => {
    expect([0, 1, 2].map(nextLevelFor)).toEqual([{ level: 'silver', left: 3 }, { level: 'silver', left: 2 }, { level: 'silver', left: 1 }]);
    expect([3, 9].map(nextLevelFor)).toEqual([{ level: 'gold', left: 7 }, { level: 'gold', left: 1 }]);
    expect([10, 24].map(nextLevelFor)).toEqual([{ level: 'diamond', left: 15 }, { level: 'diamond', left: 1 }]);
    expect([25, 26, 1000].map(nextLevelFor)).toEqual([null, null, null]);
    for (let n = 0; n <= 40; n++) {
      const next = nextLevelFor(n);
      if (next === null) { expect(levelFor(n)).toBe('diamond'); continue; }
      expect(levelFor(n + next.left)).toBe(next.level);       // that many more friends reach exactly that level
      expect(levelFor(n + next.left - 1)).not.toBe(next.level);
      expect(next.left).toBe(LEVEL_THRESHOLDS[next.level] - n);
    }
  });
});
