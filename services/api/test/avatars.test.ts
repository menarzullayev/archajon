import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, FakeAvatars, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
let fake: FakeAvatars;
let owner: string;
let treeId: string;

beforeEach(async () => {
  fake = new FakeAvatars();
  env = await makeEnv({}, { avatars: fake });
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Owner');
  treeId = await mkTree(env, owner);
});
afterEach(async () => { await env.close(); });

async function addGuess(id: number, name: string | null, hideName = false): Promise<number> {
  const token = await mkUser(env, id, name ?? `User${id}`);
  const body = hideName ? { answers: [...CORRECT], hideName: true } : guessBody([...CORRECT], name!);
  const r = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token, body });
  expect(r.status).toBe(201);
  const [row] = await env.admin`select id from core.guesses where tree_id = ${treeId} and guesser_id = ${id}`;
  return Number(row!.id);
}

async function raw(path: string, token: string) {
  const res = await env.app.request(path, { headers: { authorization: `Bearer ${token}` } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get('content-type'), cache: res.headers.get('cache-control'), bytes, text: new TextDecoder().decode(bytes) };
}

describe('GET /v1/trees/:treeId/avatars/:guessId', () => {
  it('serves a visible guesser\'s photo as image/jpeg with private caching and caches it (the port is called once)', async () => {
    const guessId = await addGuess(2, 'Jasur');
    const first = await raw(`/v1/trees/${treeId}/avatars/${guessId}`, owner);
    expect(first.status).toBe(200);
    expect(first.type).toBe('image/jpeg');
    expect(first.cache).toBe('private, max-age=300');
    expect([...first.bytes]).toEqual([...fake.photo!]);
    expect(fake.calls).toEqual([2]);
    const second = await raw(`/v1/trees/${treeId}/avatars/${guessId}`, owner);
    expect(second.status).toBe(200);
    expect([...second.bytes]).toEqual([...fake.photo!]);
    expect(fake.calls).toEqual([2]);
    // the tree response carries the photo path for the visible guess
    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    expect(view.json.ornaments[0].photo).toBe(`/v1/trees/${treeId}/avatars/${guessId}`);
  });

  it('a hidden name is 404, its tree ornament has photo null, and Telegram is never asked', async () => {
    const guessId = await addGuess(2, null, true);
    const r = await raw(`/v1/trees/${treeId}/avatars/${guessId}`, owner);
    expect(r.status).toBe(404);
    expect(JSON.parse(r.text)).toEqual({ error: 'NOT_FOUND' });
    expect(fake.calls).toEqual([]);
    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    expect(view.json.ornaments[0]).toMatchObject({ hidden: true, photo: null });
  });

  it('no photo or a Telegram error is 404, and "no photo" is cached too', async () => {
    const noPhoto = await addGuess(2, 'Jasur');
    fake.photo = null;
    expect((await raw(`/v1/trees/${treeId}/avatars/${noPhoto}`, owner)).status).toBe(404);
    expect((await raw(`/v1/trees/${treeId}/avatars/${noPhoto}`, owner)).status).toBe(404);
    expect(fake.calls).toEqual([2]);

    const broken = await addGuess(3, 'Dilnoza');
    fake.fail = true;
    const err = await raw(`/v1/trees/${treeId}/avatars/${broken}`, owner);
    expect(err.status).toBe(404);
    expect(err.text).not.toContain('secret');
    expect(err.text).not.toContain('telegram');
    expect((await raw(`/v1/trees/${treeId}/avatars/${broken}`, owner)).status).toBe(404);
    expect(fake.calls).toEqual([2, 3]);
  });

  it('hidePhoto (decision 54): the flag round-trips on /v1/me, defaults to false and does not touch the other settings', async () => {
    const t = await mkUser(env, 5, 'Hidden');
    expect((await call(env, 'GET', '/v1/me', { token: t })).json.hidePhoto).toBe(false);
    const on = await call(env, 'PUT', '/v1/me', { token: t, body: { hidePhoto: true } });
    expect(on.status).toBe(200);
    expect(on.json).toMatchObject({ languageCode: expect.any(String) });
    expect((await call(env, 'GET', '/v1/me', { token: t })).json.hidePhoto).toBe(true);
    const [row] = await env.admin`select hide_photo, notify_guess, show_name_publicly from core.user_settings where user_id = 5`;
    expect(row).toEqual({ hide_photo: true, notify_guess: true, show_name_publicly: true });
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { languageCode: 'ru' } })).status).toBe(200);   // another setting leaves it alone
    expect((await call(env, 'GET', '/v1/me', { token: t })).json.hidePhoto).toBe(true);
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { hidePhoto: false } })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: t })).json.hidePhoto).toBe(false);
    expect((await call(env, 'PUT', '/v1/me', { token: t, body: { hidePhoto: 'yes' } })).status).toBe(400);
    // nobody else's flag moves
    const other = await mkUser(env, 6, 'Other');
    expect((await call(env, 'GET', '/v1/me', { token: other })).json.hidePhoto).toBe(false);
  });

  it('a guesser who hid their photo: the tree says no photo, the avatar is 404 for everybody (the tree\'s owner too) and Telegram is never asked; turning it off brings the photo back', async () => {
    const shown = await addGuess(2, 'Jasur');
    const hidden = await addGuess(3, 'Dilnoza');
    const hiderToken = await mkUser(env, 3, 'Dilnoza');
    expect((await call(env, 'PUT', '/v1/me', { token: hiderToken, body: { hidePhoto: true } })).status).toBe(200);

    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    const byName = (n: string) => view.json.ornaments.find((o: { displayName: string }) => o.displayName === n);
    expect(byName('Dilnoza')).toMatchObject({ hidden: false, photo: null });   // the letter stays: the name is public, only the photo is private
    expect(byName('Jasur').photo).toBe(`/v1/trees/${treeId}/avatars/${shown}`);

    const asOwner = await raw(`/v1/trees/${treeId}/avatars/${hidden}`, owner);
    expect(asOwner.status).toBe(404);
    expect(JSON.parse(asOwner.text)).toEqual({ error: 'NOT_FOUND' });
    const stranger = await mkUser(env, 9, 'Stranger');
    expect((await raw(`/v1/trees/${treeId}/avatars/${hidden}`, stranger)).status).toBe(404);
    expect((await raw(`/v1/trees/${treeId}/avatars/${hidden}`, hiderToken)).status).toBe(404);
    expect(fake.calls).toEqual([]);
    expect((await raw(`/v1/trees/${treeId}/avatars/${shown}`, owner)).status).toBe(200);   // the other guesser is untouched

    // it takes effect at once even when the image was already in the server's memory cache
    expect((await call(env, 'PUT', '/v1/me', { token: hiderToken, body: { hidePhoto: false } })).status).toBe(200);
    expect((await raw(`/v1/trees/${treeId}/avatars/${hidden}`, owner)).status).toBe(200);
    expect((await call(env, 'PUT', '/v1/me', { token: hiderToken, body: { hidePhoto: true } })).status).toBe(200);
    expect((await raw(`/v1/trees/${treeId}/avatars/${hidden}`, owner)).status).toBe(404);
    const again = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    expect(again.json.ornaments.find((o: { displayName: string }) => o.displayName === 'Dilnoza').photo).toBeNull();
  });

  it('a guess id that does not exist is 404 and a malformed one is 400 INVALID_ID', async () => {
    const r = await raw(`/v1/trees/${treeId}/avatars/999999`, owner);
    expect(r.status).toBe(404);
    expect(JSON.parse(r.text)).toEqual({ error: 'NOT_FOUND' });
    expect((await raw(`/v1/trees/${treeId}/avatars/abc`, owner)).status).toBe(400);
    expect(fake.calls).toEqual([]);
    expect((await raw(`/v1/trees/not-a-uuid/avatars/1`, owner)).status).toBe(400);
  });

  it('IDOR: the right guess id under another tree id is 404, and a deleted tree or guess is 404', async () => {
    const guessId = await addGuess(2, 'Jasur');
    const otherOwner = await mkUser(env, 3, 'Other');
    const otherTree = await mkTree(env, otherOwner);
    expect((await raw(`/v1/trees/${treeId}/avatars/${guessId}`, owner)).status).toBe(200);
    const wrongTree = await raw(`/v1/trees/${otherTree}/avatars/${guessId}`, owner);
    expect(wrongTree.status).toBe(404);
    expect(JSON.parse(wrongTree.text)).toEqual({ error: 'NOT_FOUND' });
    expect(fake.calls).toEqual([2]);

    await env.admin`update core.guesses set deleted_at = now() where id = ${guessId}`;
    expect((await raw(`/v1/trees/${treeId}/avatars/${guessId}`, owner)).status).toBe(404);
    await env.admin`update core.guesses set deleted_at = null where id = ${guessId}`;

    await env.admin`update core.trees set deleted_at = now() where id = ${treeId}`;
    expect((await raw(`/v1/trees/${treeId}/avatars/${guessId}`, owner)).status).toBe(404);
    expect(fake.calls).toEqual([2]);
  });
});
