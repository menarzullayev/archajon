import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

const media = mkdtempSync(join(tmpdir(), 'archajon-api-media-'));
mkdirSync(join(media, 'exports'));
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
let env: Env, off: Env;
beforeAll(async () => {
  env = await makeEnv({ MEDIA_DIR: media }, { secrets: { ring, pepper: 'p'.repeat(40) } });
  off = await makeEnv();
});
afterAll(async () => { await env.close(); await off.close(); });

let owner: string, guest: string, other: string, treeId: string;
beforeEach(async () => {
  await reset(env);
  await env.admin`delete from core.leaderboard_cache`;
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Owner', 'samarqand'); guest = await mkUser(env, 2, 'Guest', 'samarqand'); other = await mkUser(env, 3, 'Other', 'buxoro');
  treeId = await mkTree(env, owner);
});
const guessAs = (token: string, name = 'x') => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token, body: guessBody([...CORRECT], name) });

describe('leaderboard cache', () => {
  it('without a cache the live query answers; with a fresh cache the cached order is served until the next refresh', async () => {
    await guessAs(guest);
    const live = await call(env, 'GET', '/v1/leaderboard?scope=day', { token: guest });
    expect([live.json.computedAt, live.json.entries[0].guessCount]).toEqual([null, 1]);
    await env.admin`select * from core.refresh_leaderboard()`;
    await guessAs(other);   // a second guess arrives after the refresh
    const cached = await call(env, 'GET', '/v1/leaderboard?scope=day', { token: guest });
    expect(cached.json.computedAt).not.toBeNull();
    expect(cached.json.entries[0]).toMatchObject({ treeId, guessCount: 1, ownerName: 'Owner', isMe: false });   // still the cached count
    await env.admin`select * from core.refresh_leaderboard()`;
    expect((await call(env, 'GET', '/v1/leaderboard?scope=day', { token: guest })).json.entries[0].guessCount).toBe(2);
  });

  it('names are read live (a rename shows at once) and a deleted tree vanishes from the cached board immediately', async () => {
    await guessAs(guest);
    await env.admin`select * from core.refresh_leaderboard()`;
    await env.admin`update core.users set first_name = 'Renamed' where id = 1`;
    expect((await call(env, 'GET', '/v1/leaderboard?scope=region', { token: guest })).json.entries[0].ownerName).toBe('Renamed');
    await call(env, 'DELETE', `/v1/trees/${treeId}`, { token: owner });
    expect((await call(env, 'GET', '/v1/leaderboard?scope=region', { token: guest })).json.entries.filter((e: { treeId: string }) => e.treeId === treeId)).toHaveLength(0);
  });

  it('a late refresh still serves the last cache; an empty cache answers live; region boards are per region', async () => {
    await guessAs(guest);
    await env.admin`select * from core.refresh_leaderboard()`;
    await guessAs(other);
    await env.admin`update core.leaderboard_cache set computed_at = now() - interval '16 minutes'`;
    const late = await call(env, 'GET', '/v1/leaderboard?scope=day', { token: guest });
    expect(late.json.computedAt).not.toBeNull();   // 2026-12-21: stale beats a per-request recompute at 1M answers
    expect(late.json.entries[0].guessCount).toBe(1);   // the cached count, not the live one
    await env.admin`delete from core.leaderboard_cache`;
    const r = await call(env, 'GET', '/v1/leaderboard?scope=day', { token: guest });
    expect([r.json.computedAt, r.json.entries[0].guessCount]).toEqual([null, 2]);
    await env.admin`select * from core.refresh_leaderboard()`;
    expect((await call(env, 'GET', '/v1/leaderboard?scope=region', { token: other })).json.entries).toHaveLength(0);   // Buxoro has no tree: empty, not Samarqand's board
    expect((await call(env, 'GET', '/v1/leaderboard?scope=region', { token: guest })).json.entries).toHaveLength(1);
  });
});

const sign = (raw: string, o: { ts?: number; key?: string } = {}) => {
  const ts = String(o.ts ?? Math.floor(Date.now() / 1000));
  return { 'x-internal-timestamp': ts, 'x-internal-signature': createHmac('sha256', o.key ?? 'internal-hmac-key-test').update(`${ts}.${raw}`).digest('hex') };
};
const internal = (method: string, path: string, body?: unknown, o: { ts?: number; key?: string } = {}) => {
  const raw = body === undefined ? '' : JSON.stringify(body);
  return call(env, method, path, { ...(body === undefined ? {} : { raw }), headers: sign(raw, o) });
};

describe('internal endpoints for the bot', () => {
  it('tree summaries need a valid signature inside the 30 s window; unknown and deleted trees are 404', async () => {
    await guessAs(guest);
    // decision 58: the own-tree summary also names the best guesser and the next level (the by-id route below does not)
    expect((await internal('GET', '/internal/users/1/tree')).json).toEqual({ treeId, title: 'Mening archam', guessCount: 1, ownerId: 1, ownerName: null, top: { name: 'x', score: 10, total: 10 }, next: { level: 'silver', left: 2 }, trees: 1, friends: 1 });
    expect((await internal('GET', `/internal/trees/${treeId.toUpperCase()}`)).json.treeId).toBe(treeId);
    expect((await call(env, 'GET', '/internal/users/1/tree')).status).toBe(401);
    expect((await internal('GET', '/internal/users/1/tree', undefined, { key: 'wrong-key-wrong-key' })).status).toBe(401);
    expect((await internal('GET', '/internal/users/1/tree', undefined, { ts: Math.floor(Date.now() / 1000) - 60 })).status).toBe(401);
    expect((await internal('GET', '/internal/users/99/tree')).status).toBe(404);
    expect((await internal('GET', '/internal/trees/not-a-uuid')).status).toBe(400);
    await call(env, 'DELETE', `/v1/trees/${treeId}`, { token: owner });
    expect((await internal('GET', `/internal/trees/${treeId}`)).status).toBe(404);
  });

  it('the session token of a user is not a key to /internal', async () => {
    expect((await call(env, 'GET', '/internal/users/1/tree', { token: owner })).status).toBe(401);
  });

  it('group membership: confirm, leave, validation; the signature covers the body', async () => {
    const body = { userId: 2, title: 'Friends', present: true };
    expect((await internal('POST', '/internal/groups/-1001/members', body)).status).toBe(200);
    expect((await env.admin`select core.is_member(-1001, 2) as m`)[0]!.m).toBe(true);
    expect((await internal('POST', '/internal/groups/-1001/members', { ...body, present: false })).status).toBe(200);
    expect((await env.admin`select core.is_member(-1001, 2) as m`)[0]!.m).toBe(false);
    const tampered = JSON.stringify({ ...body, userId: 3 });
    expect((await call(env, 'POST', '/internal/groups/-1001/members', { raw: tampered, headers: sign(JSON.stringify(body)) })).status).toBe(401);
    expect((await internal('POST', '/internal/groups/-1001/members', { userId: 'x', present: true })).status).toBe(400);
    expect((await internal('POST', '/internal/groups/abc/members', body)).status).toBe(400);
  });
});

describe('anonymous group secrets', () => {
  const confirm = (chat: number, user: number, present = true) => internal('POST', `/internal/groups/${chat}/members`, { userId: user, title: 'G', present });
  it('answers 404 FEATURE_OFF when the keys are not configured', async () => {
    await off.admin`insert into core.users(id, first_name) values (2, 'x') on conflict do nothing`;
    const t = await mkUser(off, 2);
    expect((await call(off, 'GET', '/v1/groups/-1001/secrets', { token: t })).json).toEqual({ error: 'FEATURE_OFF' });
  });
  it('only members the bot confirmed can write or read; leaving closes access; the author is never in the answer', async () => {
    expect((await call(env, 'POST', '/v1/groups/-1001/secrets', { token: guest, body: { body: 'I like pineapple pizza' } })).json).toEqual({ error: 'NOT_MEMBER' });
    await confirm(-1001, 2); await confirm(-1001, 3);
    const w = await call(env, 'POST', '/v1/groups/-1001/secrets', { token: guest, body: { body: 'I like pineapple pizza' } });
    expect(w.status).toBe(201);
    const r = await call(env, 'GET', '/v1/groups/-1001/secrets', { token: other });
    expect(r.json.secrets).toHaveLength(1);
    expect(r.json.secrets[0]).toMatchObject({ id: w.json.id, body: 'I like pineapple pizza' });
    expect(r.text).not.toMatch(/author|hash|"2"|guest/i);
    await confirm(-1001, 3, false);
    expect((await call(env, 'GET', '/v1/groups/-1001/secrets', { token: other })).json).toEqual({ error: 'NOT_MEMBER' });
    expect((await call(env, 'GET', '/v1/groups/-1002/secrets', { token: guest })).json).toEqual({ error: 'NOT_MEMBER' });   // membership is per group
  });
  it('validation and the daily limit', async () => {
    await confirm(-1001, 2);
    expect((await call(env, 'POST', '/v1/groups/-1001/secrets', { token: guest, body: { body: 'no' } })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/groups/-1001/secrets', { token: guest, body: { body: 'ok text', extra: 1 } })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/groups/zero/secrets', { token: guest, body: { body: 'ok text' } })).status).toBe(400);
    for (let i = 0; i < 10; i++) expect((await call(env, 'POST', '/v1/groups/-1001/secrets', { token: guest, body: { body: `secret number ${i}` } })).status).toBe(201);
    expect((await call(env, 'POST', '/v1/groups/-1001/secrets', { token: guest, body: { body: 'the eleventh' } })).json).toEqual({ error: 'RATE_LIMITED' });
  });
});

describe('export download', () => {
  const ready = async (userId: number, o: { status?: string; file?: boolean; path?: string } = {}) => {
    const [row] = await env.admin`insert into core.data_exports(user_id) values (${userId}) returning id`;
    const id = row!.id as string;
    if ((o.status ?? 'ready') === 'ready') {
      if (o.file !== false) writeFileSync(join(media, 'exports', `${id}.json`), JSON.stringify({ userId, hello: 'world' }));
      await env.admin`update core.data_exports set status = 'ready', ready_at = now(), expires_at = now() + interval '6 days', asset_path = ${o.path ?? `exports/${id}.json`}, bytes = 10 where id = ${id}`;
    }
    return id;
  };
  it('the owner gets the file as a private attachment; other users get 404', async () => {
    const id = await ready(2);
    const r = await env.app.request(`/v1/me/export/${id}/download`, { headers: { authorization: `Bearer ${guest}` } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toContain('attachment');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(JSON.parse(await r.text())).toEqual({ userId: 2, hello: 'world' });
    expect((await call(env, 'GET', `/v1/me/export/${id}/download`, { token: other })).status).toBe(404);
    expect((await call(env, 'GET', `/v1/me/export/${id}/download`)).status).toBe(401);
    expect((await call(env, 'GET', '/v1/me/export/not-a-uuid/download', { token: guest })).status).toBe(400);
  });
  it('not ready = 409, expired = 410, missing file = 404, an odd stored path is never opened, no MEDIA_DIR = 503', async () => {
    expect((await call(env, 'GET', `/v1/me/export/${await ready(2, { status: 'requested' })}/download`, { token: guest })).json).toEqual({ error: 'NOT_READY' });
    const old = await ready(2);
    await env.admin`update core.data_exports set expires_at = now() - interval '1 minute' where id = ${old}`;
    expect((await call(env, 'GET', `/v1/me/export/${old}/download`, { token: guest })).status).toBe(410);
    expect((await call(env, 'GET', `/v1/me/export/${await ready(2, { file: false })}/download`, { token: guest })).status).toBe(404);
    mkdirSync(join(media, 'private'), { recursive: true }); writeFileSync(join(media, 'private', 'key.json'), '{"leak":true}');   // a real file outside exports/ that must never be served
    const evil = await ready(2, { path: 'private/key.json' });   // not an exports/<uuid>.json name
    expect((await call(env, 'GET', `/v1/me/export/${evil}/download`, { token: guest })).status).toBe(404);
    await expect(ready(2, { path: 'exports/../../etc/passwd' })).rejects.toThrow(/asset_path_check/);   // the database itself refuses traversal
    const [row] = await off.admin`insert into core.users(id, first_name) values (2, 'x') on conflict do nothing returning id`;
    void row;
    const t = await mkUser(off, 2);
    const [e] = await off.admin`insert into core.data_exports(user_id) values (2) returning id`;
    await off.admin`update core.data_exports set status = 'ready', ready_at = now(), expires_at = now() + interval '1 day', asset_path = ${`exports/${e!.id}.json`}, bytes = 1 where id = ${e!.id}`;
    expect((await call(off, 'GET', `/v1/me/export/${e!.id}/download`, { token: t })).status).toBe(503);
  });
  it('a banned user can still download their data', async () => {
    const id = await ready(2);
    await env.admin`update core.users set banned_at = now() where id = 2`;
    expect((await call(env, 'GET', '/v1/trees/me', { token: guest })).json).toEqual({ error: 'BANNED' });
    expect((await call(env, 'GET', `/v1/me/export/${id}/download`, { token: guest })).status).toBe(200);
  });
});
