// Idea 43: several trees, one per topic (migrations 0101-0103).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, CORRECT, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); });

const make = (token: string, topic: string, title: string) => call(env, 'POST', '/v1/trees', { token, body: { title, topic, questions: CORRECT.map((correct, i) => ({ questionId: i + 1, correct })) } });
const list = async (token: string) => (await call(env, 'GET', '/v1/me/trees', { token })).json.trees as { id: string; title: string; topic: string; guessCount: number; current: boolean }[];

describe('one tree per topic', () => {
  it('several topics at once make several trees, the same topic twice makes one; the newest is current', async () => {
    const t = await mkUser(env, 1);
    const r = await Promise.all([make(t, 'friends', 'A'), make(t, 'friends', 'A2'), make(t, 'family', 'B')]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 201, 409]);
    const c = (await make(t, 'sport', 'C')).json.id;
    expect((await list(t)).filter((x) => x.current).map((x) => x.id)).toEqual([c]);
  });
  it('a deleted tree cannot be restored next to a new one of the same topic, but can next to another topic', async () => {
    const t = await mkUser(env, 1);
    const old = (await make(t, 'friends', 'A')).json.id;
    expect((await call(env, 'DELETE', `/v1/trees/${old}`, { token: t })).status).toBe(200);
    await make(t, 'friends', 'B');
    expect((await call(env, 'POST', `/v1/trees/${old}/restore`, { token: t })).status).not.toBe(200);
    expect((await list(t)).map((x) => x.title)).toEqual(['B']);
    const other = (await make(t, 'sport', 'C')).json.id;
    await call(env, 'DELETE', `/v1/trees/${other}`, { token: t });
    expect((await call(env, 'POST', `/v1/trees/${other}/restore`, { token: t })).status).toBe(200);
    expect((await list(t)).map((x) => x.title)).toEqual(['B', 'C']);
  });
});

describe('a person with several trees', () => {
  it('one tree per topic; the list, the current tree and the switch; a stranger\'s tree cannot be chosen', async () => {
    const t = await mkUser(env, 1); const other = await mkUser(env, 2);
    const a = (await make(t, 'friends', 'Do\'stlar')).json.id; const b = (await make(t, 'family', 'Oila')).json.id;
    expect((await make(t, 'family', 'Yana oila')).status).toBe(409);
    const foreign = await mkTree(env, other);
    expect((await list(t)).map((x) => [x.id, x.topic, x.current])).toEqual([[a, 'friends', false], [b, 'family', true]]);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(b);
    expect((await call(env, 'PUT', '/v1/me/current-tree', { token: t, body: { treeId: a } })).json).toEqual({ id: a });
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(a);
    await call(env, 'PUT', '/v1/me/current-tree', { token: t, body: { treeId: b } });
    expect((await call(env, 'PUT', '/v1/me/current-tree', { token: t, body: { treeId: foreign } })).status).toBe(404);
    // the chosen tree is deleted: the other one takes its place
    expect((await call(env, 'DELETE', `/v1/trees/${b}`, { token: t })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/trees/me', { token: t })).json.id).toBe(a);
  });

  it('the bot\'s own-tree route gives the current tree and the totals over all trees', async () => {
    const t = await mkUser(env, 1); const f = await mkUser(env, 2); const g = await mkUser(env, 3);
    const a = (await make(t, 'friends', 'A')).json.id; const b = (await make(t, 'family', 'B')).json.id;
    for (const [tok, id] of [[f, a], [f, b], [g, b]] as const) expect((await call(env, 'POST', `/v1/trees/${id}/guess`, { token: tok, body: { answers: CORRECT, displayName: 'X' } })).status).toBe(201);
    const { internalCall } = await import('./matrix.ts');
    expect((await internalCall(env, 'GET', '/internal/users/1/tree')).json).toMatchObject({ treeId: b, guessCount: 2, trees: 2, friends: 2 });
  });
  it('pushes: with several trees the claim adds the tree\'s topic to a push about one of them; with one tree, a stranger\'s tree or a bad id it adds nothing (0110)', async () => {
    const t = await mkUser(env, 1); const other = await mkUser(env, 2);
    const a = (await make(t, 'friends', 'A')).json.id as string; const foreign = await mkTree(env, other);
    const claim = async (user: number, payload: Record<string, unknown>) => {
      await env.admin`delete from core.notifications`;
      await env.admin`select core.enqueue_notification(${user}, 'gift_received', ${env.admin.json(payload as never)}, ${`k:${Math.random()}`}, true)`;
      await env.admin`update core.notifications set send_after = now() - interval '1 second'`;
      return (await env.admin<{ payload: Record<string, unknown> }[]>`select payload from core.notification_claim(20)`)[0]!.payload;
    };
    const one = await claim(1, { treeId: a, giftId: 'star' });
    expect(one).toMatchObject({ treeId: a, giftId: 'star' });
    expect(one).not.toHaveProperty('treeTopic');                                    // one tree: the push is as it was
    const b = (await make(t, 'family', 'B')).json.id as string;
    expect(await claim(1, { treeId: b, giftId: 'star' })).toMatchObject({ treeId: b, giftId: 'star', treeTopic: 'family' });
    expect(await claim(1, { treeId: a })).toMatchObject({ treeTopic: 'friends' });
    expect(await claim(1, { treeId: foreign })).not.toHaveProperty('treeTopic');   // not the person's own tree
    expect(await claim(1, { treeId: 'not-a-uuid' })).not.toHaveProperty('treeTopic');
    expect(await claim(1, { text: 'x' })).not.toHaveProperty('treeTopic');
    expect((await call(env, 'DELETE', `/v1/trees/${b}`, { token: t })).status).toBe(200);
    expect(await claim(1, { treeId: a })).not.toHaveProperty('treeTopic');         // one living tree again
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
