import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

const refs = (ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) => ids.map((id, i) => ({ questionId: id, correct: CORRECT[i]! }));
const custom = (n: number) => ({ body: `Maxsus savol ${n}?`, options: ['bir', 'ikki', 'uch', "to'rt"], correct: 2 });
const create = (token: string, over: Record<string, unknown> = {}) =>
  call(env, 'POST', '/v1/trees', { token, body: { title: 'Archam', topic: 'friends', questions: refs(), ...over } });

describe('GET /v1/questions', () => {
  it('playful questions: the owner sees their own name, a friend sees the owner\'s, both get the emojis; the bank keeps the token', async () => {
    const owner = await mkUser(env, 71, "Shoh$&'rux");
    await env.admin`delete from core.questions`;
    for (let i = 1; i <= 10; i++) await env.admin`insert into core.questions (topic, lang, body, options, emojis) values ('playful', ${i === 1 ? 'ar' : 'uz'}, ${`{name} savol ${i}?`}, ${env.admin.json(['a', 'b', 'c', 'd'])}, ${env.admin.json(['🍎', '🍊', '🍋', '🍇'])})`;
    const mine = await call(env, 'GET', '/v1/questions?topic=playful&lang=uz&limit=50', { token: owner });
    expect(mine.json.questions).toHaveLength(9);
    for (const q of mine.json.questions) expect(q).toMatchObject({ body: expect.stringMatching(/^Shoh\$&'rux savol/), emojis: ['🍎', '🍊', '🍋', '🍇'] });
    const ids = (await env.admin<{ id: number }[]>`select id from core.questions order by id`).map((r) => r.id);
    const made = await call(env, 'POST', '/v1/trees', { token: owner, body: { title: 'x', topic: 'playful', questions: ids.map((questionId) => ({ questionId, correct: 0 })) } });
    expect(made.status).toBe(201);
    const quiz = await call(env, 'GET', `/v1/trees/${made.json.id}/quiz`, { token: await mkUser(env, 72, 'Dilnoza') });
    expect(quiz.json.questions[1]).toMatchObject({ body: "Shoh$&'rux savol 2?", emojis: ['🍎', '🍊', '🍋', '🍇'] });
    expect(quiz.json.questions[0].body).toBe("\u2068Shoh$&'rux\u2069 savol 1?"); // isolated in Arabic
    expect(quiz.json.questions[0]).not.toHaveProperty('lang');
  });
  it('returns a random sample of built-in questions without any correctness info', async () => {
    const t = await mkUser(env, 1);
    await env.admin`insert into core.users (id, first_name) values (2, 'Au') on conflict do nothing`;
    await env.admin`insert into core.questions (topic, lang, body, options, author_id) values ('friends','uz','Begona maxsus savol',${env.admin.json(['a', 'b', 'c', 'd'])}, 2)`;
    const r = await call(env, 'GET', '/v1/questions?topic=friends&lang=uz&limit=7', { token: t });
    expect(r.status).toBe(200);
    expect(r.json.questions).toHaveLength(7);
    for (const q of r.json.questions) expect(Object.keys(q).sort()).toEqual(['body', 'emojis', 'id', 'options']);
    expect(r.text).not.toContain('Begona'); // user-authored questions are never served as built-in
    expect(r.text.toLowerCase()).not.toContain('correct');
  });

  it('"mixed" and "own" draw from every built-in topic; a topic with its own bank stays inside it (owner decision 25)', async () => {
    const t = await mkUser(env, 1);
    await seedQuestions(env, 12, 'family');
    await seedQuestions(env, 12, 'followers');
    const topics = async (topic: string) => {
      const r = await call(env, 'GET', `/v1/questions?topic=${topic}&lang=uz&limit=50`, { token: t });
      expect(r.status).toBe(200);
      const ids = r.json.questions.map((q: { id: number }) => q.id);
      return new Set((await env.admin<{ topic: string }[]>`select topic from core.questions where id in ${env.admin(ids)}`).map((x) => x.topic));
    };
    expect([...await topics('mixed')].sort()).toEqual(['family', 'followers', 'friends']);
    expect([...await topics('own')].sort()).toEqual(['family', 'followers', 'friends']);
    expect([...await topics('followers')]).toEqual(['followers']);
  });

  it('filters by topic/lang and validates and caps the limit', async () => {
    const t = await mkUser(env, 1);
    await seedQuestions(env, 3, 'family', 'ru');
    const ru = await call(env, 'GET', '/v1/questions?lang=ru&topic=family', { token: t });
    expect(ru.json.questions).toHaveLength(3);
    expect((await call(env, 'GET', '/v1/questions?topic=nope', { token: t })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/questions?limit=51', { token: t })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/questions?limit=0', { token: t })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/questions?lang=xx', { token: t })).status).toBe(400);
    expect((await call(env, 'GET', '/v1/questions?limit=50', { token: t })).status).toBe(200);
  });
});

describe('POST /v1/trees', () => {
  it('creates a tree with 10 built-in questions and emits tree.created.v1', async () => {
    const t = await mkUser(env, 1);
    const r = await create(t);
    expect(r.status).toBe(201);
    expect(await env.admin`select 1 from core.tree_questions where tree_id = ${r.json.id}`).toHaveLength(10);
    const ob = await env.admin`select payload from core.outbox where topic = 'tree.created.v1'`;
    expect(ob[0]?.payload).toEqual({ treeId: r.json.id, ownerId: 1 });
  });

  it('allows custom questions and stores them as the author\'s own; with the topic "own" all ten are (owner decisions 25-26)', async () => {
    const t = await mkUser(env, 1);
    const r = await create(t, { questions: [...refs([1, 2, 3, 4, 5, 6, 7]), custom(1), custom(2), custom(3)] });
    expect(r.status).toBe(201);
    const rows = await env.admin`select author_id, topic from core.questions where author_id = 1`;
    expect(rows).toHaveLength(3);
    expect(rows[0]?.topic).toBe('friends');
    const t2 = await mkUser(env, 2);
    const own = await create(t2, { topic: 'own', questions: Array.from({ length: 10 }, (_, i) => custom(i + 1)) });
    expect(own.status).toBe(201);
    expect(await env.admin`select 1 from core.questions where author_id = 2 and topic = 'own'`).toHaveLength(10);
    expect(await env.admin`select topic from core.trees where owner_id = 2`).toEqual([{ topic: 'own' }]);
  });

  it('rejects bad custom shapes and duplicates', async () => {
    const t = await mkUser(env, 1);
    const base = refs([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const bad = [
      { ...custom(1), body: 'abcd' }, // 4 chars
      { ...custom(1), body: 'x'.repeat(201) },
      { ...custom(1), options: ['a', 'b', 'c'] },
      { ...custom(1), options: ['a', 'b', 'c', 'd', 'e'] },
      { ...custom(1), options: ['a', 'A', 'c', 'd'] }, // duplicate option
      { ...custom(1), options: ['a', 'b', 'c', ''] },
      { ...custom(1), correct: 4 },
      { ...custom(1), correct: -1 },
    ];
    for (const b of bad) expect((await create(t, { questions: [...base, b] })).status).toBe(400);
    expect((await create(t, { questions: refs([1, 1, 3, 4, 5, 6, 7, 8, 9, 10]) })).status).toBe(400); // duplicate id
    expect(await env.admin`select 1 from core.trees`).toHaveLength(0);
  });

  it('validates title, topic, question count and correct option', async () => {
    const t = await mkUser(env, 1);
    expect((await create(t, { title: '' })).status).toBe(400);
    expect((await create(t, { title: '   ' })).status).toBe(400);
    expect((await create(t, { title: 'x'.repeat(33) })).status).toBe(400);
    expect((await create(t, { topic: 'nope' })).status).toBe(400);
    expect((await create(t, { topic: 'team' })).status).toBe(400);
    expect((await create(t, { questions: refs().slice(0, 9) })).status).toBe(400);
    expect((await create(t, { questions: [...refs(), ...refs([11])] })).status).toBe(400);
    expect((await create(t, { questions: refs().map((q, i) => (i === 0 ? { ...q, correct: 4 } : q)) })).status).toBe(400);
    expect((await create(t, { evil: 1 })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/trees', { token: t, raw: '{nope' })).json).toEqual({ error: 'INVALID_JSON' });
    expect((await create(t, { title: 'x'.repeat(32) })).status).toBe(201);
  });

  it('allows exactly one personal tree per user (409) even in parallel', async () => {
    const t = await mkUser(env, 1);
    const rs = await Promise.all(Array.from({ length: 6 }, () => create(t)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.json.error === 'TREE_EXISTS')).toBe(true);
    expect(await env.admin`select 1 from core.trees`).toHaveLength(1);
    expect(await env.admin`select 1 from core.outbox where topic = 'tree.created.v1'`).toHaveLength(1);
  });

  it('rejects unknown ids and other users\' custom questions, leaving nothing behind', async () => {
    const t = await mkUser(env, 1);
    const t2 = await mkUser(env, 2);
    expect((await create(t, { questions: refs([1, 2, 3, 4, 5, 6, 7, 8, 9, 999]) })).json).toEqual({ error: 'UNKNOWN_QUESTION' });
    const mine = await create(t2, { questions: [...refs([1, 2, 3, 4, 5, 6, 7, 8, 9]), custom(1)] });
    expect(mine.status).toBe(201);
    const [cq] = await env.admin`select id from core.questions where author_id = 2`;
    expect((await create(t, { questions: refs([1, 2, 3, 4, 5, 6, 7, 8, 9, cq!.id]) })).json).toEqual({ error: 'UNKNOWN_QUESTION' });
    expect(await env.admin`select 1 from core.trees where owner_id = 1`).toHaveLength(0); // rolled back
    await env.admin`update core.questions set active = false where id = 1`;
    expect((await create(t, { questions: refs() })).status).toBe(400); // inactive built-in
  });
});

describe('tree views and editing', () => {
  it('public view has no correct answers and no owner id', async () => {
    const owner = await mkUser(env, 1, 'Madina');
    const id = await mkTree(env, owner);
    const viewer = await mkUser(env, 2);
    const r = await call(env, 'GET', `/v1/trees/${id}`, { token: viewer });
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(['acceptsGuesses', 'findNumber', 'guessCount', 'id', 'isOwner', 'level', 'ornaments', 'ownerName', 'title', 'topic', 'visibility']);
    expect(r.json).toMatchObject({ title: 'Mening archam', ownerName: 'Madina', level: 'plain', isOwner: false });
    expect(r.text.toLowerCase()).not.toContain('correct');
    expect(r.text).not.toContain('"ownerId"');
    expect((await call(env, 'GET', `/v1/trees/${id}`, { token: owner })).json.isOwner).toBe(true);
  });

  it('GET /v1/trees/me, 404s and malformed ids', async () => {
    const t = await mkUser(env, 1);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).status).toBe(404);
    const id = await mkTree(env, t);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(id);
    expect((await call(env, 'GET', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666', { token: t })).status).toBe(404);
    expect((await call(env, 'GET', '/v1/trees/not-a-uuid', { token: t })).status).toBe(400);
    expect((await call(env, 'GET', "/v1/trees/1'%20or%20'1'='1", { token: t })).status).toBe(400);
  });

  it('only the owner can edit; others get 403 and the title is unchanged', async () => {
    const owner = await mkUser(env, 1);
    const other = await mkUser(env, 2);
    const id = await mkTree(env, owner);
    const bad = await call(env, 'PATCH', `/v1/trees/${id}`, { token: other, body: { title: 'Hacked' } });
    expect(bad).toMatchObject({ status: 403, json: { error: 'NOT_OWNER' } });
    expect((await env.admin`select title from core.trees where id = ${id}`)[0]?.title).toBe('Mening archam');
    expect((await call(env, 'PATCH', `/v1/trees/${id}`, { token: owner, body: { title: '' } })).status).toBe(400);
    expect((await call(env, 'PATCH', `/v1/trees/${id}`, { token: owner, body: { title: 'ok', level: 'diamond' } })).status).toBe(400);
    expect((await call(env, 'PATCH', '/v1/trees/6f1b2d3e-1111-4222-8333-444455556666', { token: owner, body: { title: 'x' } })).status).toBe(404);
    expect((await call(env, 'PATCH', `/v1/trees/${id}`, { token: owner, body: { title: 'Yangi' } })).status).toBe(200);
    expect((await env.admin`select title from core.trees where id = ${id}`)[0]?.title).toBe('Yangi');
  });
});

describe('PUT /v1/me', () => {
  it('sets region and language, rejects anything else', async () => {
    const t = await mkUser(env, 1);
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { region: 'samarqand', languageCode: 'ru' } })).json).toEqual({ region: 'samarqand', languageCode: 'ru', timezone: 'Asia/Tashkent' });
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'en' } })).json).toEqual({ region: 'samarqand', languageCode: 'en', timezone: 'Asia/Tashkent' });
    // ARCHA.57 G7: null = "Boshqa": the person leaves the regional ranking; a request without region keeps whatever is stored
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { region: null } })).json).toEqual({ region: null, languageCode: 'en', timezone: 'Asia/Tashkent' });
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { region: 'buxoro' } })).json).toMatchObject({ region: 'buxoro' });
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'ru' } })).json).toMatchObject({ region: 'buxoro' });
    await call(env, 'PUT', '/v1/me', { token: t, body: { region: 'samarqand', languageCode: 'en' } });   // back to what the rest of this test expects
    for (const body of [{ region: 'mars' }, { languageCode: 'de' }, {}, { region: 'buxoro', isAdmin: true }, { region: 5 }]) {
      expect((await call(env, 'PUT', '/v1/me', { token: t, body })).status).toBe(400);
    }
    expect((await call(env, 'GET', '/v1/me', { token: t })).json).toMatchObject({ region: 'samarqand', languageCode: 'en', hasTree: false });
  });
});
