// Idea 13: a tree is found by its number only when its owner switched it on; closed, deleted and opted-out trees look the same as a miss.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { signedHeaders as signedHeadersImport } from './matrix.ts';

let env: Env; let owner: string; let other: string; let tree: string;
beforeAll(async () => { env = await makeEnv({}); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env);
  owner = await mkUser(env, 1, 'Owner');
  other = await mkUser(env, 2, 'Seeker');
  tree = await mkTree(env, owner);
});
const put = (on: boolean, token = owner, id = tree) => call(env, 'PUT', `/v1/trees/${id}/find-number`, { token, body: { on } });
const find = (n: string, token = other) => call(env, 'GET', `/v1/trees/by-number/${n}`, { token });

describe('find by number (idea 13)', () => {
  it('off by default; the owner switches it on: a 6-digit number, the same one on a repeat, removed when switched off', async () => {
    const [row] = await env.admin<{ n: string | null }[]>`select find_number as n from core.trees where id = ${tree}`;
    expect(row!.n).toBeNull();
    const on = await put(true);
    expect(on.status).toBe(200);
    const num = on.json.findNumber as string;
    expect(num).toMatch(/^[1-9]\d{5}$/);
    expect((await put(true)).json.findNumber).toBe(num);
    expect((await put(false)).json.findNumber).toBeNull();
  });
  it('a stranger finds the opted-in tree; after switching off it is a miss again', async () => {
    const num = (await put(true)).json.findNumber as string;
    const hit = await find(num);
    expect(hit.status).toBe(200);
    expect(hit.json).toMatchObject({ treeId: tree, title: 'Mening archam' });
    await put(false);
    expect((await find(num)).status).toBe(404);
  });
  it('only the owner can switch it; a bad number is refused', async () => {
    expect((await put(true, other)).status).toBe(403);
    expect((await find('12345')).status).toBe(400);   // the id must be six digits
  });
  it('a closed tree is not returned, and an opted-out tree and a miss give the same answer (no enumeration hints)', async () => {
    const num = (await put(true)).json.findNumber as string;
    await env.admin`update core.trees set visibility = 'closed' where id = ${tree}`;
    const closed = await find(num);
    const miss = await find('999999');
    expect(closed.status).toBe(404);
    expect(closed.json).toEqual(miss.json);
    expect(closed.status).toBe(miss.status);
  });
  it('a deleted tree is not returned', async () => {
    const num = (await put(true)).json.findNumber as string;
    await env.admin`update core.trees set deleted_at = now() where id = ${tree}`;
    expect((await find(num)).status).toBe(404);
  });
  it('a person can search 30 times an hour; the 31st is refused, misses count too', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await find('100001')).status);
    expect(statuses.filter((s) => s === 404)).toHaveLength(30);
    expect(statuses[30]).toBe(429);
  });
});

// the bot's internal search: the body is signed as a whole, and it shares the same hourly limit as the Mini App search
describe('find by number from the bot (internal, signed)', () => {
  const signedHeaders = signedHeadersImport;
  it('a signed call finds the opted-in tree for the person named in it; a tampered body is refused', async () => {
    const num = (await put(true)).json.findNumber as string;
    const raw = JSON.stringify({ uid: 2, n: num });
    const ok = await call(env, 'POST', '/internal/find-number', { raw, headers: signedHeaders(raw, { nowMs: env.clock.ms }) });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ result: 'found', tree: { treeId: tree } });
    const other = JSON.stringify({ uid: 2, n: '999999' });
    const tampered = await call(env, 'POST', '/internal/find-number', { raw: other, headers: signedHeaders(raw, { nowMs: env.clock.ms }) });
    expect(tampered.status).toBe(401);
    const unsigned = await call(env, 'POST', '/internal/find-number', { raw });
    expect(unsigned.status).toBe(401);
  });
  it('a bad body is refused; a miss reads notfound', async () => {
    const bad = JSON.stringify({ uid: 'x', n: '123456' });
    expect((await call(env, 'POST', '/internal/find-number', { raw: bad, headers: signedHeaders(bad, { nowMs: env.clock.ms }) })).status).toBe(400);
    const miss = JSON.stringify({ uid: 2, n: '999999' });
    expect((await call(env, 'POST', '/internal/find-number', { raw: miss, headers: signedHeaders(miss, { nowMs: env.clock.ms }) })).json).toEqual({ result: 'notfound' });
  });
  it('the bot and the Mini App share one limit: 30 searches an hour, the 31st from either is limited', async () => {
    const raw = (n: string) => JSON.stringify({ uid: 2, n });
    for (let i = 0; i < 30; i++) await call(env, 'POST', '/internal/find-number', { raw: raw('100001'), headers: signedHeaders(raw('100001'), { nowMs: env.clock.ms }) });
    expect((await find('100001')).status).toBe(429);
    expect((await call(env, 'POST', '/internal/find-number', { raw: raw('100001'), headers: signedHeaders(raw('100001'), { nowMs: env.clock.ms }) })).json).toEqual({ result: 'limited' });
  });
});

