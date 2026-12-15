// Keyset pagination of GET /v1/trees/:id/ornaments (`cursor` / `nextCursor`), next to the old `offset`.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env, owner: string, viewer: string, treeId: string;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Owner'); viewer = await mkUser(env, 2, 'Viewer');
  treeId = await mkTree(env, owner);
  // 23 guesses: scores cycle 0..9, created_at in 5 distinct seconds so ties on (score, created_at) are common and the id decides
  for (let i = 0; i < 23; i++) {
    await mkUser(env, 100 + i);
    await env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values (${treeId}, ${100 + i}, ${`g${i}`}, ${(i * 7) % 10}, '[]', '2030-01-01 00:00:00+00'::timestamptz + ${i % 5} * interval '1 second' + ${i} * interval '1 microsecond')`;
  }
});
const page = (q: string) => call(env, 'GET', `/v1/trees/${treeId}/ornaments${q}`, { token: viewer });

describe('ornaments: keyset pagination', () => {
  it('walking by cursor returns every ornament exactly once, in the same order and with the same slots as one big page', async () => {
    const all = (await page('?limit=50')).json;
    expect(all.ornaments).toHaveLength(23);
    expect(all.nextCursor).toBeNull();
    const seen: unknown[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r = await page(`?limit=5${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      expect(r.status).toBe(200);
      seen.push(...r.json.ornaments);
      cursor = r.json.nextCursor;
      pages++;
    } while (cursor && pages < 20);
    expect(pages).toBe(5);
    expect(seen).toEqual(all.ornaments);
    expect(all.ornaments.map((o: { slot: number }) => o.slot)).toEqual(Array.from({ length: 23 }, (_, i) => i));
    const scores = all.ornaments.map((o: { score: number }) => o.score);
    expect(scores).toEqual([...scores].sort((x, y) => y - x));
  });

  it('nextCursor is null exactly on the last page, also when the total is a multiple of the limit', async () => {
    expect((await page('?limit=23')).json.nextCursor).toBeNull();
    expect((await page('?limit=22')).json.nextCursor).toEqual(expect.any(String));
    const r = await page('?limit=20');
    const last = await page(`?limit=20&cursor=${encodeURIComponent(r.json.nextCursor)}`);
    expect([last.json.ornaments.length, last.json.nextCursor]).toEqual([3, null]);
  });

  it('a guess that arrives between two pages does not shift or repeat anything already read (offset paging would)', async () => {
    const first = await page('?limit=10');
    await mkUser(env, 999);
    await env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, 999, 'newcomer', 10, '[]')`;   // best score: would be slot 0
    const second = await page(`?limit=10&cursor=${encodeURIComponent(first.json.nextCursor)}`);
    const names = [...first.json.ornaments, ...second.json.ornaments].map((o: { displayName: string }) => o.displayName);
    expect(new Set(names).size).toBe(20);
    expect(names).not.toContain('newcomer');
    expect(second.json.ornaments[0].slot).toBe(10);
  });

  it('offset still works as before, and now also returns nextCursor that continues from the same place', async () => {
    const viaOffset = await page('?limit=5&offset=5');
    expect(viaOffset.json.ornaments.map((o: { slot: number }) => o.slot)).toEqual([5, 6, 7, 8, 9]);
    const viaCursor = await page(`?limit=5&cursor=${encodeURIComponent(viaOffset.json.nextCursor)}`);
    expect(viaCursor.json.ornaments.map((o: { slot: number }) => o.slot)).toEqual([10, 11, 12, 13, 14]);
    const all = (await page('?limit=50')).json.ornaments;
    expect([...viaOffset.json.ornaments, ...viaCursor.json.ornaments]).toEqual(all.slice(5, 15));
  });

  it('refuses a bad cursor, a cursor together with an offset, and a forged cursor that is not the exact shape', async () => {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const bad = ['garbage', '!!!', enc({ score: 1 }), enc([1, 'x', 1, 1]), enc([1, '2030-01-01 00:00:00+00', 'one', 1]), enc([-1, '2030-01-01 00:00:00+00', 1, 0]), enc([1, "2030'; drop table core.guesses;--", 1, 0]), enc([1, '2030-01-01 00:00:00+00', 1]), 'x'.repeat(201)];
    for (const cursor of bad) {
      const r = await page(`?cursor=${encodeURIComponent(cursor)}`);
      expect([r.status, r.json], cursor.slice(0, 40)).toEqual([400, { error: 'INVALID_QUERY' }]);
    }
    const good = (await page('?limit=5')).json.nextCursor;
    expect((await page(`?cursor=${encodeURIComponent(good)}&offset=5`)).status).toBe(400);
    expect((await page(`?cursor=${encodeURIComponent(good)}&offset=0`)).status).toBe(200);
    expect((await env.admin`select count(*)::int as n from core.guesses`)[0]!.n).toBe(23);
  });

  it('a cursor from one tree does not leak another tree: the tree id of the path always decides', async () => {
    const other = await mkUser(env, 500);
    const otherTree = await mkTree(env, other);
    const cursor = (await page('?limit=5')).json.nextCursor;
    const r = await call(env, 'GET', `/v1/trees/${otherTree}/ornaments?cursor=${encodeURIComponent(cursor)}`, { token: viewer });
    expect(r.status).toBe(200);
    expect(r.json.ornaments).toEqual([]);   // that tree has no guesses; nothing of the first tree appears
  });

  it('skips deleted guesses and answers 404 for a deleted or unknown tree', async () => {
    await env.admin`update core.guesses set deleted_at = now() where display_name = 'g0'`;
    const all = (await page('?limit=50')).json.ornaments;
    expect(all).toHaveLength(22);
    expect(all.map((o: { displayName: string }) => o.displayName)).not.toContain('g0');
    expect((await call(env, 'GET', '/v1/trees/00000000-0000-4000-8000-000000000009/ornaments', { token: viewer })).status).toBe(404);
  });
});
