import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string;
let treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  treeId = await mkTree(env, owner);
});

const guess = (token: string) => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token, body: guessBody(CORRECT) });
const place = (token: string, body: unknown) => call(env, 'PUT', `/v1/trees/${treeId}/ornament`, { token, body });
const take = (token: string) => call(env, 'DELETE', `/v1/trees/${treeId}/ornament`, { token });
const view = (token: string) => call(env, 'GET', `/v1/trees/${treeId}`, { token });
const stats = async () => (await env.admin`select views::int as views, guesses_count from core.tree_stats where tree_id = ${treeId}`)[0];
const events = async () => (await env.admin<{ kind: string }[]>`select kind from core.tree_events where tree_id = ${treeId} order by id`).map((r) => r.kind);

describe('ornaments (B4 item 1)', () => {
  it('a friend who answered hangs an ornament, and the tree shows where it hangs', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    expect((await guess(f)).status).toBe(201);
    const r = await place(f, { slot: 17, branch: 4, color: '#fdd835' });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ treeId, slot: 17, branch: 4, color: '#fdd835' });
    const v = await view(f);
    expect(v.json.ornaments.find((o: any) => o.placement)?.placement).toEqual({ slot: 17, branch: 4, color: '#fdd835' });
    expect(await events()).toContain('ornament');
  });

  it('refuses: no answer yet (403), a second ornament (409), a taken slot (409), a colour off the palette, branch 12, slot 200 (400)', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    const g = await mkUser(env, 3, 'Dilnoza');
    expect((await place(f, { slot: 1, branch: 1, color: '#e53935' })).status).toBe(403);
    await guess(f);
    await guess(g);
    expect((await place(f, { slot: 1, branch: 1, color: '#e53935' })).status).toBe(201);
    expect((await place(f, { slot: 2, branch: 1, color: '#e53935' })).status).toBe(409);
    expect((await place(g, { slot: 1, branch: 2, color: '#43a047' })).status).toBe(409);
    expect((await place(g, { slot: 3, branch: 2, color: '#000000' })).status).toBe(400);
    expect((await place(g, { slot: 3, branch: 12, color: '#43a047' })).status).toBe(400);
    expect((await place(g, { slot: 200, branch: 0, color: '#43a047' })).status).toBe(400);
    expect((await place(g, { slot: 3, branch: 0, color: '#43a047' })).status).toBe(201);
  });

  it('taking the ornament down frees the slot and says whether anything was removed', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    await guess(f);
    await place(f, { slot: 5, branch: 0, color: '#8e24aa' });
    expect((await take(f)).json).toEqual({ removed: true });
    expect((await take(f)).json).toEqual({ removed: false });
    const g = await mkUser(env, 3, 'Dilnoza');
    await guess(g);
    expect((await place(g, { slot: 5, branch: 0, color: '#8e24aa' })).status).toBe(201);
  });

  it('views by others are counted; the owner looking at the own tree is not', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    await view(f);
    await view(f);
    await view(owner);
    expect(Number((await stats())!.views)).toBe(2);
  });

  it('answering writes the guess event and the counter; a 15th answer writes level_up', async () => {
    for (let i = 0; i < 14; i++) await guess(await mkUser(env, 100 + i, `G${i}`));
    expect(Number((await stats())?.guesses_count ?? 0)).toBe(14);
    const f = await mkUser(env, 200, 'Last');
    await guess(f);
    expect((await stats())!.guesses_count).toBe(15);
    expect((await events()).filter((k) => k === 'guess')).toHaveLength(15);
    expect(await events()).toContain('level_up');
  });

  it('a placement is for the answering person only: nobody else can take or move it', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    await guess(f);
    await place(f, { slot: 9, branch: 9, color: '#00897b' });
    const stranger = await mkUser(env, 3, 'Dilnoza');
    expect((await take(stranger)).json).toEqual({ removed: false });
    expect((await place(stranger, { slot: 10, branch: 9, color: '#00897b' })).status).toBe(403);
  });
});
