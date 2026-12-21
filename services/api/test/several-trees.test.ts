// Idea 43 groundwork (migration 0101): several trees, one per topic. On prod the old index still allows one tree per person;
// the tests of "several" drop that index first, as the later migration will.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, CORRECT, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

const make = (token: string, topic: string, title: string) => call(env, 'POST', '/v1/trees', { token, body: { title, topic, questions: CORRECT.map((correct, i) => ({ questionId: i + 1, correct })) } });
const list = async (token: string) => (await call(env, 'GET', '/v1/me/trees', { token })).json.trees as { id: string; title: string; topic: string; guessCount: number; current: boolean }[];

describe('until the points rules ship: one tree per person, whatever way is tried', () => {
  it('a second topic is 409, also when sent at the same time', async () => {
    const t = await mkUser(env, 1);
    const r = await Promise.all([make(t, 'friends', 'A'), make(t, 'family', 'B'), make(t, 'sport', 'C')]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409]);
    expect(await list(t)).toHaveLength(1);
  });
  it('restoring a deleted tree next to a new one of another topic does not make two', async () => {
    const t = await mkUser(env, 1);
    const old = (await make(t, 'friends', 'A')).json.id;
    expect((await call(env, 'DELETE', `/v1/trees/${old}`, { token: t })).status).toBe(200);
    expect((await make(t, 'family', 'B')).status).toBe(201);
    expect((await call(env, 'POST', `/v1/trees/${old}/restore`, { token: t })).status).not.toBe(200);
    expect((await list(t)).map((x) => x.title)).toEqual(['B']);
  });
});

describe('with the old index gone', () => {
  beforeEach(async () => { await env.admin`drop index if exists core.trees_one_personal_per_user`; });
  afterAll(async () => { await env.admin`truncate core.users cascade`; await env.admin`create unique index if not exists trees_one_personal_per_user on core.trees(owner_id) where kind = 'personal' and deleted_at is null`; });

  it('one tree per topic; the list, the current tree and the switch; a stranger\'s tree cannot be chosen', async () => {
    const t = await mkUser(env, 1); const other = await mkUser(env, 2);
    const a = (await make(t, 'friends', 'Do\'stlar')).json.id; const b = (await make(t, 'family', 'Oila')).json.id;
    expect((await make(t, 'family', 'Yana oila')).status).toBe(409);
    const foreign = await mkTree(env, other);
    expect((await list(t)).map((x) => [x.id, x.topic, x.current])).toEqual([[a, 'friends', true], [b, 'family', false]]);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(a);
    expect((await call(env, 'PUT', '/v1/me/current-tree', { token: t, body: { treeId: b } })).json).toEqual({ id: b });
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(b);
    expect((await call(env, 'PUT', '/v1/me/current-tree', { token: t, body: { treeId: foreign } })).status).toBe(404);
    // the chosen tree is deleted: the other one takes its place
    expect((await call(env, 'DELETE', `/v1/trees/${b}`, { token: t })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(a);
  });

  it('one letter box for all trees, each letter with its tree; the person is offered to friends once', async () => {
    const t = await mkUser(env, 1); const f = await mkUser(env, 2, 'Dilnoza');
    const a = (await make(t, 'friends', 'Do\'stlar')).json.id; const b = (await make(t, 'family', 'Oila')).json.id;
    for (const id of [a, b]) {
      expect((await call(env, 'POST', `/v1/trees/${id}/guess`, { token: f, body: { answers: CORRECT, displayName: 'Dilnoza' } })).status).toBe(201);
      expect((await call(env, 'POST', `/v1/trees/${id}/letters`, { token: f, body: { body: `Yangi yil muborak ${id}` } })).status).toBe(201);
    }
    const box = (await call(env, 'GET', '/v1/trees/me/letters', { token: t })).json.letters as { treeId: string; treeTitle: string }[];
    expect(box.map((l) => l.treeTitle).sort()).toEqual(['Do\'stlar', 'Oila']);
    expect((await call(env, 'GET', '/v1/me', { token: f })).status).toBe(200);
  });

  it('deletion removes every tree of the person and the export lists every one', async () => {
    const t = await mkUser(env, 1);
    await make(t, 'friends', 'A'); await make(t, 'family', 'B');
    const [e] = await env.admin<{ x: { trees: unknown[] } }[]>`select core.export_user_data(1) as x`;
    expect(e!.x.trees).toHaveLength(2);
    await env.admin`select core.request_deletion(1)`;
    await env.admin`select core.process_deletion(1, true)`;
    expect((await env.admin`select 1 from core.trees where owner_id = 1`)).toHaveLength(0);
  });

  it('one reminder a day for a person with several trees, about the current one', async () => {
    const t = await mkUser(env, 1);
    await make(t, 'friends', 'A'); const b = (await make(t, 'family', 'B')).json.id;
    await call(env, 'PUT', '/v1/me/current-tree', { token: t, body: { treeId: b } });
    await env.admin`select core.enqueue_archa_reminders()`;
    const n = await env.admin<{ payload: { treeId: string } }[]>`select payload from core.notifications where user_id = 1 and kind = 'archa_reminder'`;
    expect(n.map((x) => x.payload.treeId)).toEqual([b]);
  });
});
