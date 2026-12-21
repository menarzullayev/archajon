// Owner decision 81: the group game's two HMAC doors: the questions of a game and the points of a finished one. The ledger is faked; the questions are real rows.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, CORRECT, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

const ask = (userIds: number[], lang = 'uz') => internalCall(env, 'POST', '/internal/group-game/questions', { lang, userIds });
const reward = (body: unknown) => internalCall(env, 'POST', '/internal/group-game/reward', body);

describe('POST /internal/group-game/questions', () => {
  it('a playful question names the person of the round; someone the server does not know never gets one', async () => {
    await mkUser(env, 21, 'Nodira');
    await env.admin`update core.questions set active = false where author_id is null`;
    for (let i = 0; i < 2; i++) await env.admin`insert into core.questions (topic, lang, body, options, emojis) values ('playful', 'uz', ${`{name} savol ${i}?`}, ${env.admin.json(['a', 'b', 'c', 'd'])}, ${env.admin.json(['🍎', '🍊', '🍋', '🍇'])})`;
    const r = await ask([21]);
    expect(r.json.questions[0].body).toMatch(/^Nodira savol/);
    expect((await ask([999_999])).status).toBe(503);
  });
  it('one question per round from the bank in the group language, none twice, never an answer', async () => {
    const r = await ask([11, 12, 13, 11, 12]);
    expect(r.status).toBe(200);
    expect(r.json.questions).toHaveLength(5);
    expect(new Set(r.json.questions.map((q: { body: string }) => q.body)).size).toBe(5);
    for (const q of r.json.questions) {
      expect(Object.keys(q).sort()).toEqual(['body', 'options', 'own']);
      expect(q.options).toHaveLength(4);
      expect(q.own).toBe(false);
    }
  });

  it('a person with a tree is asked a question of THEIR tree (own: true) and the secret answer stays home', async () => {
    const token = await mkUser(env, 21);
    await mkTree(env, token, CORRECT);
    const r = await ask([21, 22]);
    expect(r.json.questions[0].own).toBe(true);
    expect(r.json.questions[1].own).toBe(false);
    const ownIds = (await env.admin`select q.body from core.tree_questions tq join core.trees t on t.id = tq.tree_id join core.questions q on q.id = tq.question_id where t.owner_id = 21`).map((x) => x.body);
    expect(ownIds).toContain(r.json.questions[0].body);
    expect(r.text).not.toMatch(/correct/i);
  });

  it('a removed or deleted tree is not used; a language with no questions is a 503, not an empty game', async () => {
    const token = await mkUser(env, 31);
    await mkTree(env, token, CORRECT);
    await env.admin`update core.trees set removed_by_moderation = true where owner_id = 31`;
    expect((await ask([31])).json.questions[0].own).toBe(false);
    const none = await ask([31], 'ru');
    expect([none.status, none.json.error]).toEqual([503, 'NOT_CONFIGURED']);
  });

  it('is refused without a valid signature and with a bad body', async () => {
    expect((await call(env, 'POST', '/internal/group-game/questions', { body: { lang: 'uz', userIds: [1] } })).status).toBe(401);
    for (const bad of [{ lang: 'xx', userIds: [1] }, { lang: 'uz', userIds: [] }, { lang: 'uz', userIds: [1, 2, 3, 4, 5, 6] }, { lang: 'uz', userIds: [0] }, { lang: 'uz', userIds: [1], extra: 1 }]) {
      expect((await internalCall(env, 'POST', '/internal/group-game/questions', bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe('POST /internal/group-game/reward', () => {
  const gameId = randomUUID();
  it('books 5, 3 and 1 under the ledger reason group_game with the key groupgame:<game>:<person>', async () => {
    await mkUser(env, 41);
    const r1 = await reward({ gameId, userId: 41, place: 1 });
    expect([r1.status, r1.json.status, r1.json.hasAccount]).toEqual([200, 'paid', true]);
    await reward({ gameId, userId: 42, place: 2 });
    await reward({ gameId, userId: 43, place: 3 });
    expect(env.ledger.credits.map((c) => [c.userId, c.delta, c.reason, c.idempotencyKey, c.ref])).toEqual([
      [41, 5, 'group_game', `groupgame:${gameId}:41`, gameId], [42, 3, 'group_game', `groupgame:${gameId}:42`, gameId], [43, 1, 'group_game', `groupgame:${gameId}:43`, gameId],
    ]);
  });

  it('a person who never opened the bot is still paid (the ledger opens the account) and the bot is told to point them to it', async () => {
    const r = await reward({ gameId, userId: 777, place: 1 });
    expect([r.json.status, r.json.hasAccount]).toEqual(['paid', false]);
    expect(env.ledger.credits).toHaveLength(1);
  });

  it('a replay is a duplicate; the ledger\'s daily limit is a final "refused"; a banned or deleted person is refused before the ledger is asked', async () => {
    await reward({ gameId, userId: 51, place: 1 });
    expect((await reward({ gameId, userId: 51, place: 1 })).json.status).toBe('duplicate');
    env.ledger.creditRefuse = { status: 429, code: 'EARN_LIMIT' };
    expect((await reward({ gameId, userId: 52, place: 2 })).json.status).toBe('refused');
    await mkUser(env, 53); await env.admin`update core.users set banned_at = now() where id = 53`;
    const before = env.ledger.credits.length;
    expect((await reward({ gameId, userId: 53, place: 1 })).json).toEqual({ status: 'refused', hasAccount: true });
    expect(env.ledger.credits).toHaveLength(before);
  });

  it('a ledger that is down is a 502 without details, so the bot tries again later', async () => {
    env.ledger.fail = true;
    const r = await reward({ gameId, userId: 61, place: 1 });
    expect([r.status, r.json.error]).toEqual([502, 'PAYMENT_UNAVAILABLE']);
    expect(r.text).not.toContain('12345');
  });

  it('is signed, strict and bounded: places 1-3 only, a real game id, no extra fields', async () => {
    expect((await call(env, 'POST', '/internal/group-game/reward', { body: { gameId, userId: 1, place: 1 } })).status).toBe(401);
    for (const bad of [{ gameId, userId: 1, place: 4 }, { gameId, userId: 1, place: 0 }, { gameId: 'x', userId: 1, place: 1 }, { gameId, userId: -1, place: 1 }, { gameId, userId: 1, place: 1, points: 99 }]) {
      expect((await reward(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(env.ledger.credits).toHaveLength(0);
  });
});
