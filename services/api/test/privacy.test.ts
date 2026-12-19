import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

// ARCHA.35: tree visibility (link | unlisted | closed) and hidden guesser names.
let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string; let guest: string; let treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina', 'samarqand');
  guest = await mkUser(env, 2, 'Sam', 'samarqand');
  treeId = await mkTree(env, owner);
});

const setVis = (token: string, visibility: unknown, id = treeId) => call(env, 'PUT', `/v1/trees/${id}/visibility`, { token, body: { visibility } });
const guess = (token: string, body: unknown, id = treeId) => call(env, 'POST', `/v1/trees/${id}/guess`, { token, body });
const visOf = async (id = treeId) => (await env.admin`select visibility from core.trees where id = ${id}`)[0]?.visibility;
const guessRows = async () => env.admin`select guesser_id::int as guesser, display_name, name_hidden from core.guesses order by id`;
const board = async (token: string, scope: string) => ((await call(env, 'GET', `/v1/leaderboard?scope=${scope}`, { token })).json.entries as { treeId: string }[]).map((e) => e.treeId);

describe('tree visibility', () => {
  it('every tree is "link" by default and the owner (only) sees the setting', async () => {
    expect(await visOf()).toBe('link');
    const mine = (await call(env, 'GET', '/v1/trees/me', { token: owner })).json;
    expect(mine).toMatchObject({ visibility: 'link', acceptsGuesses: true });
    const theirs = (await call(env, 'GET', `/v1/trees/${treeId}`, { token: guest })).json;
    expect(theirs).toMatchObject({ visibility: null, acceptsGuesses: true });
  });

  it('a tree can be created unlisted or closed, and an unknown value is refused', async () => {
    const t3 = await mkUser(env, 3, 'Third');
    const mk = (visibility: unknown) => call(env, 'POST', '/v1/trees', { token: t3, body: { title: 'Mine', topic: 'friends', visibility, questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) } });
    expect((await mk('public')).status).toBe(400);
    expect(await env.admin`select 1 from core.trees where owner_id = 3`).toHaveLength(0);
    const ok = await mk('unlisted');
    expect(ok.status).toBe(201);
    expect(await visOf(ok.json.id)).toBe('unlisted');
  });

  it('only the owner changes it; the answer says which value is stored', async () => {
    const r = await setVis(owner, 'unlisted');
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ id: treeId, visibility: 'unlisted' });
    expect(await visOf()).toBe('unlisted');
    const other = await setVis(guest, 'closed');
    expect([other.status, other.json.error]).toEqual([403, 'NOT_OWNER']);
    expect(await visOf()).toBe('unlisted');
    expect((await setVis(owner, 'secret')).status).toBe(400);
    expect((await setVis(owner, 'closed', '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    await env.admin`update core.trees set deleted_at = now() where id = ${treeId}`;
    expect((await setVis(owner, 'closed')).status).toBe(404);
  });

  it('closed: no new guess and no quiz for anybody; nothing is stored; the owner reopens and guesses work again', async () => {
    expect((await setVis(owner, 'closed')).status).toBe(200);
    const g = await guess(guest, guessBody([...CORRECT]));
    expect([g.status, g.json.error]).toEqual([403, 'TREE_CLOSED']);
    expect(await guessRows()).toHaveLength(0);
    const q = await call(env, 'GET', `/v1/trees/${treeId}/quiz`, { token: guest });
    expect([q.status, q.json.error]).toEqual([403, 'TREE_CLOSED']);
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: guest })).json).toMatchObject({ acceptsGuesses: false, visibility: null });
    expect((await call(env, 'GET', '/v1/trees/me', { token: owner })).json).toMatchObject({ acceptsGuesses: false, visibility: 'closed' });
    expect((await setVis(owner, 'link')).status).toBe(200);
    expect((await guess(guest, guessBody([...CORRECT]))).status).toBe(201);
  });

  it('a guess made before closing stays, and closing does not undo it', async () => {
    expect((await guess(guest, guessBody([...CORRECT]))).status).toBe(201);
    await setVis(owner, 'closed');
    expect(await guessRows()).toHaveLength(1);
    expect((await call(env, 'GET', `/v1/trees/${treeId}/ornaments`, { token: guest })).json.ornaments).toHaveLength(1);
  });

  it('unlisted: guessable by link, levels still count', async () => {
    await setVis(owner, 'unlisted');
    expect((await guess(guest, guessBody([...CORRECT]))).status).toBe(201);
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: guest })).json).toMatchObject({ guessCount: 1, acceptsGuesses: true });
  });

  describe('rankings list "link" trees only', () => {
    let tU: string; let tC: string; let viewer: string; let uTok: string;
    beforeEach(async () => {
      const u = uTok = await mkUser(env, 3, 'Unlisted', 'samarqand'); const c = await mkUser(env, 4, 'Closed', 'samarqand');
      viewer = await mkUser(env, 5, 'Viewer', 'samarqand');
      tU = await mkTree(env, u); tC = await mkTree(env, c);
      for (const t of [treeId, tU, tC]) await guess(viewer, guessBody([...CORRECT]), t);   // the viewer guessed every tree: all three are "friends"
      expect((await setVis(u, 'unlisted', tU)).status).toBe(200); expect((await setVis(c, 'closed', tC)).status).toBe(200);
    });

    it('day, region and friends hide unlisted and closed trees (live queries)', async () => {
      for (const scope of ['day', 'region', 'friends']) expect(await board(viewer, scope), scope).toEqual([treeId]);
    });

    it('the cached boards are filtered too, also when a tree changed after the last refresh', async () => {
      await env.admin`select * from core.refresh_leaderboard()`;
      for (const scope of ['day', 'region']) expect(await board(viewer, scope), scope).toEqual([treeId]);
      await setVis(owner, 'unlisted');
      for (const scope of ['day', 'region', 'friends']) expect(await board(viewer, scope), `${scope} after hiding the last listed tree`).toEqual([]);
    });

    it('a tree that is listed again shows up again', async () => {
      expect((await setVis(uTok, 'link', tU)).status).toBe(200);
      expect((await board(viewer, 'day')).sort()).toEqual([treeId, tU].sort());
    });
  });
});

describe('hidden guesser name', () => {
  it('stores the guesser id but not the typed name; the owner and everybody else read "Anonim"', async () => {
    const r = await guess(guest, { answers: [...CORRECT], displayName: 'Secret Sam', hideName: true });
    expect(r.status).toBe(201);
    expect(await guessRows()).toEqual([{ guesser: 2, display_name: 'Anonim', name_hidden: true }]);
    const third = await mkUser(env, 3, 'Third');
    for (const token of [owner, third, guest]) {
      const v = await call(env, 'GET', `/v1/trees/${treeId}`, { token });
      // the guess id (W5b) goes to the tree owner only; it is the row id, never the guesser's user id
      expect(v.json.ornaments).toEqual([{ ...(token === owner ? { id: expect.any(Number) } : {}), displayName: 'Anonim', hidden: true, score: 10, slot: 0, photo: null }]);
      expect(v.text).not.toContain('Secret Sam');
      const o = await call(env, 'GET', `/v1/trees/${treeId}/ornaments`, { token });
      expect(o.json.ornaments[0]).toMatchObject({ displayName: 'Anonim', hidden: true });
      expect(o.text).not.toContain('Secret Sam');
    }
  });

  it('the label is in the language of the reader', async () => {
    await guess(guest, { answers: [...CORRECT], hideName: true });
    await call(env, 'PUT', '/v1/me', { token: owner, body: { languageCode: 'ru' } });
    expect((await call(env, 'GET', '/v1/trees/me', { token: owner })).json.ornaments[0].displayName).toBe('Аноним');
    await call(env, 'PUT', '/v1/me', { token: owner, body: { languageCode: 'en' } });
    expect((await call(env, 'GET', `/v1/trees/${treeId}/ornaments`, { token: owner })).json.ornaments[0].displayName).toBe('Anonymous');
  });

  it('a name is needed unless the name is hidden', async () => {
    for (const body of [{ answers: [...CORRECT] }, { answers: [...CORRECT], hideName: false }, { answers: [...CORRECT], hideName: 'yes', displayName: 'X' }]) {
      const r = await guess(guest, body);
      expect([r.status, r.json.error], JSON.stringify(body)).toEqual([400, 'INVALID_BODY']);
    }
    expect(await guessRows()).toHaveLength(0);
    const shown = await guess(guest, { answers: [...CORRECT], displayName: 'Sam K', hideName: false });
    expect(shown.status).toBe(201);
    expect(await guessRows()).toEqual([{ guesser: 2, display_name: 'Sam K', name_hidden: false }]);
    expect((await call(env, 'GET', '/v1/trees/me', { token: owner })).json.ornaments[0]).toMatchObject({ displayName: 'Sam K', hidden: false });
  });

  it('a hidden and a shown guess side by side; the second guess of the same person is still refused', async () => {
    await guess(guest, { answers: [...CORRECT], hideName: true });
    const t3 = await mkUser(env, 3, 'Third');
    await guess(t3, guessBody([...CORRECT], 'Dilya'));
    const again = await guess(guest, guessBody([...CORRECT], 'Sam'));
    expect([again.status, again.json.error]).toEqual([409, 'ALREADY_GUESSED']);
    expect((await call(env, 'GET', '/v1/trees/me', { token: owner })).json.ornaments.map((o: { displayName: string }) => o.displayName).sort()).toEqual(['Anonim', 'Dilya']);
  });

  it('letters: a hidden guesser gives no hint letter and an opened letter says "Anonim" in the language of the owner; a shown one keeps both', async () => {
    const t3 = await mkUser(env, 3, 'Third');
    await guess(guest, { answers: [...CORRECT], hideName: true });
    await guess(t3, guessBody([...CORRECT], 'Dilya'));
    await call(env, 'POST', `/v1/trees/${treeId}/letters`, { token: guest, body: { body: 'from the hidden one' } });
    await call(env, 'POST', `/v1/trees/${treeId}/letters`, { token: t3, body: { body: 'from Dilya' } });
    await env.admin`update core.letters set opens_at = now() - interval '1 day'`;
    await call(env, 'PUT', '/v1/me', { token: owner, body: { languageCode: 'ru' } });
    const letters = (await call(env, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters as { body: string; authorName: string; hintLetter: string | null }[];
    expect(letters.map((l) => [l.body, l.authorName, l.hintLetter])).toEqual([['from the hidden one', 'Аноним', null], ['from Dilya', 'Dilya', 'D']]);
  });

  it('the admin side still knows who wrote it (the id is kept for abuse handling)', async () => {
    await guess(guest, { answers: [...CORRECT], hideName: true });
    expect((await env.admin`select guesser_id::int as g from core.guesses where name_hidden`)[0]!.g).toBe(2);
  });
});
