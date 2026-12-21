import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string;
let author: string;
let treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  author = await mkUser(env, 2, 'Zafar');
  treeId = await mkTree(env, owner);
});

const SECRET = 'SECRET-LETTER-BODY-xyzzy-1234';
const post = (token: string, body: unknown, id = treeId) => call(env, 'POST', `/v1/trees/${id}/letters`, { token, body });
const mine = (token = owner) => call(env, 'GET', '/v1/trees/me/letters', { token });

describe('wishes box', () => {
  it('before opens_at the owner sees only id, hint and created_at', async () => {
    const r = await post(author, { body: SECRET });
    expect(r.status).toBe(201);
    expect(Object.keys(r.json).sort()).toEqual(['createdAt', 'id', 'opensAt', 'remaining', 'self', 'treeRemaining']);
    const [row] = await env.admin`select opens_at from core.letters`;
    expect(row?.opens_at.toISOString()).toBe('2026-12-31T19:00:00.000Z'); // 2027-01-01 00:00 Asia/Tashkent
    await env.admin`update core.letters set opens_at = now() + interval '1 day'`;
    const l = await mine();
    expect(l.status).toBe(200);
    expect(l.json.letters).toHaveLength(1);
    expect(Object.keys(l.json.letters[0]).sort()).toEqual(['blocked', 'createdAt', 'hintLetter', 'hintWords', 'id', 'opened', 'opensAt', 'self', 'treeId', 'treeTitle']);
    expect(l.json.letters[0]).toMatchObject({ opened: false, hintLetter: 'Z' });
    expect(l.text).not.toContain(SECRET);
    expect(l.text).not.toContain('authorId');
    expect(l.text).not.toContain('Zafar');
  });

  it('after opens_at the owner gets full letters', async () => {
    await post(author, { body: SECRET });
    await env.admin`update core.letters set opens_at = now() - interval '1 minute'`;
    const l = await mine();
    expect(l.json.letters[0]).toMatchObject({ opened: true, body: SECRET, authorName: 'Zafar', hintLetter: 'Z' });
    expect(l.text).not.toContain('authorId');
  });

  it('the hint uses the name the author guessed with, and is upper-cased', async () => {
    await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: author, body: guessBody(CORRECT, 'ali') });
    await post(author, { body: SECRET });
    await env.admin`update core.letters set opens_at = now() + interval '1 day'`;
    expect((await mine()).json.letters[0].hintLetter).toBe('A');
  });

  it('the body never appears in ANY response before opens_at, on any endpoint, for any caller', async () => {
    const third = await mkUser(env, 3, 'Third');
    await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: author, body: guessBody(CORRECT, 'Zafar') });
    const created = await post(author, { body: SECRET });
    await env.admin`update core.letters set opens_at = now() + interval '1 day'`;
    const responses = [created.text];
    const gets = ['/v1/me', '/v1/trees/me', `/v1/trees/${treeId}`, `/v1/trees/${treeId}/quiz`, `/v1/trees/${treeId}/ornaments`, '/v1/trees/me/letters',
      '/v1/leaderboard?scope=day', '/v1/leaderboard?scope=friends', '/v1/leaderboard?scope=region', '/v1/questions', '/health'];
    for (const token of [owner, author, third]) {
      for (const p of gets) responses.push((await call(env, 'GET', p, { token })).text);
      responses.push((await post(token, { body: SECRET + '2' })).text);
      responses.push((await call(env, 'PATCH', `/v1/trees/${treeId}`, { token, body: { title: 'x' } })).text);
      responses.push((await call(env, 'PUT', '/v1/me', { token, body: { region: 'buxoro' } })).text);
    }
    expect(responses.length).toBeGreaterThan(30);
    for (const t of responses) {
      expect(t).not.toContain('SECRET-LETTER');
    }
  });

  it('only the tree owner reads letters: other users see their own box (404 without a tree), never the owner\'s', async () => {
    await post(author, { body: SECRET });
    await env.admin`update core.letters set opens_at = now() - interval '1 minute'`; // even when opened
    expect((await mine(author)).status).toBe(404);
    const authorTree = await mkTree(env, author, CORRECT, 'Zafar archasi');
    expect(authorTree).toBeTruthy();
    const l = await mine(author);
    expect(l.json.letters).toEqual([]);
    expect(l.text).not.toContain(SECRET);
  });

  it('rejects empty, whitespace, too long (501) and malformed letters; accepts exactly 500', async () => {
    for (const body of [{ body: '' }, { body: '   ' }, { body: 'x'.repeat(501) }, {}, { body: 5 }, { body: 'ok', authorId: 5 }, { body: 'ok', opens_at: '2020-01-01' }, []]) {
      expect((await post(author, body)).status).toBe(400);
    }
    expect(await env.admin`select 1 from core.letters`).toHaveLength(0);
    expect((await post(author, { body: 'x'.repeat(500) })).status).toBe(201);
  });

  it('the owner cannot write to their own box; unknown trees 404; opens_at cannot be chosen by the client', async () => {
    expect((await post(owner, { body: 'hi' })).status).toBe(403);
    expect((await post(author, { body: 'hi' }, '6f1b2d3e-1111-4222-8333-444455556666')).status).toBe(404);
    expect((await post(author, { body: 'hi' }, 'nope')).status).toBe(400);
    await post(author, { body: 'hi' });
    const [row] = await env.admin`select opens_at > now() as closed from core.letters`;
    expect(row?.closed).toBe(true);
  });
});

describe('POST /v1/letters/:id/unlock (paid early opening)', () => {
  let env2: Env;
  beforeAll(async () => { env2 = await makeEnv(); });
  afterAll(async () => { await env2.close(); });
  beforeEach(async () => { await reset(env2); await seedQuestions(env2, 30); });
  const setup = async () => {
    const owner = await mkUser(env2, 1); const friend = await mkUser(env2, 2);
    const tree = await mkTree(env2, owner);
    const w = await call(env2, 'POST', `/v1/trees/${tree}/letters`, { token: friend, body: { body: 'a wish for you' } });
    return { owner, friend, tree, letter: w.json.id as number };
  };

  it('the owner pays at the ledger, the letter opens and its text appears; paying again is free', async () => {
    const { owner, letter } = await setup();
    expect((await call(env2, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters[0]).toMatchObject({ opened: false });
    const r = await call(env2, 'POST', `/v1/letters/${letter}/unlock`, { token: owner });
    expect([r.status, r.json]).toEqual([200, { opened: true, charged: 3, balance: 17 }]);
    expect(env2.ledger.spends).toEqual([{ userId: 1, itemId: 'letter_unlock', idempotencyKey: `unlock:1:${letter}`, ref: `letter:${letter}` }]);
    expect((await call(env2, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters[0]).toMatchObject({ opened: true, body: 'a wish for you' });
    expect((await call(env2, 'POST', `/v1/letters/${letter}/unlock`, { token: owner })).json).toEqual({ opened: true, charged: 0 });
    expect(env2.ledger.spends).toHaveLength(1);   // no second charge
  });
  it('only the tree owner can unlock; deleted, unknown and malformed ids are refused before any charge', async () => {
    const { owner, friend, letter } = await setup();
    expect((await call(env2, 'POST', `/v1/letters/${letter}/unlock`, { token: friend })).json).toEqual({ error: 'NOT_OWNER' });
    expect((await call(env2, 'POST', '/v1/letters/999999/unlock', { token: owner })).status).toBe(404);
    expect((await call(env2, 'POST', '/v1/letters/abc/unlock', { token: owner })).status).toBe(400);
    await env2.admin`update core.letters set deleted_at = now()`;
    expect((await call(env2, 'POST', `/v1/letters/${letter}/unlock`, { token: owner })).status).toBe(404);
    expect(env2.ledger.spends).toHaveLength(0);
  });
  it('not enough points leaves the letter closed; a ledger outage is a generic 502', async () => {
    const { owner, letter } = await setup();
    env2.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    expect((await call(env2, 'POST', `/v1/letters/${letter}/unlock`, { token: owner })).json).toEqual({ error: 'INSUFFICIENT_POINTS' });
    env2.ledger.spendError = null; env2.ledger.fail = true;
    const down = await call(env2, 'POST', `/v1/letters/${letter}/unlock`, { token: owner });
    expect([down.status, down.json, down.text.includes('12345')]).toEqual([502, { error: 'PAYMENT_UNAVAILABLE' }, false]);
    expect((await call(env2, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters[0]).toMatchObject({ opened: false });
  });
});
