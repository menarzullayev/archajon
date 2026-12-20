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

const card = (token: string, kind: string, query = '?lang=en') => call(env, 'GET', `/v1/trees/${treeId}/share-card/${kind}${query}`, { token });
const shared = (token: string, kind: string) => call(env, 'POST', `/v1/trees/${treeId}/share-card/${kind}/shared`, { token });
const views = async (kind: string) => (await env.admin`select coalesce(sum(views), 0)::int as n from core.share_cards where tree_id = ${treeId} and kind = ${kind}`)[0]!.n;
const shares = async () => (await env.admin`select coalesce(shares, 0)::int as n from core.tree_stats where tree_id = ${treeId}`)[0]?.n ?? 0;

describe('share cards (B4 item 2)', () => {
  it('serves an SVG card for each kind, counts the view, and the card follows the answers', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    const r = await card(f, 'story');
    expect(r.status).toBe(200);
    expect(r.text.startsWith('<svg')).toBe(true);
    expect(r.text).toContain('width="1080" height="1920"');
    expect(r.text).toContain('startapp=tree_' + treeId);
    expect(await views('story')).toBe(1);
    await card(f, 'story');
    expect(await views('story')).toBe(2);
    expect((await card(f, 'og')).text).toContain('width="1200" height="630"');
    expect((await card(f, 'qr')).text).toContain('width="600" height="600"');
    // the card version is the number of answers (at least 1): one answer keeps version 1, the second starts version 2 from zero views
    await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: f, body: guessBody(CORRECT, 'Z') });
    await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: await mkUser(env, 3, 'Dilnoza'), body: guessBody(CORRECT, 'D') });
    await card(f, 'story');
    expect((await env.admin`select count(*)::int as n from core.share_cards where tree_id = ${treeId} and kind = 'story'`)[0]!.n).toBe(2);
  });

  it('the title and the link are escaped: a tree title with markup cannot break the card (negative case)', async () => {
    await env.admin`update core.trees set title = ${'<img src=x onerror=alert(1)>'} where id = ${treeId}`;
    const f = await mkUser(env, 2, 'Zarina');
    const r = await card(f, 'og');
    expect(r.text).not.toContain('<img');
    expect(r.text).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('refuses an unknown kind or language (400), a missing tree (404), and a closed tree to others (403) while the owner still sees it', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    expect((await card(f, 'poster')).status).toBe(400);
    expect((await card(f, 'story', '?lang=xx')).status).toBe(400);
    expect((await call(env, 'GET', `/v1/trees/00000000-0000-4000-8000-000000000000/share-card/story`, { token: f })).status).toBe(404);
    await env.admin`update core.trees set visibility = 'closed' where id = ${treeId}`;
    expect((await card(f, 'story')).status).toBe(403);
    expect((await card(owner, 'story')).status).toBe(200);
  });

  it('a share is counted once per call in the tree stats; a stranger to a closed tree cannot count one', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    expect((await shared(f, 'story')).status).toBe(201);
    expect((await shared(f, 'og')).status).toBe(201);
    expect(await shares()).toBe(2);
    await env.admin`update core.trees set visibility = 'closed' where id = ${treeId}`;
    expect((await shared(f, 'story')).status).toBe(403);
    expect(await shares()).toBe(2);
  });

  it('a request without a session is refused', async () => {
    const r = await call(env, 'GET', `/v1/trees/${treeId}/share-card/story`, {});
    expect(r.status).toBe(401);
  });
});
