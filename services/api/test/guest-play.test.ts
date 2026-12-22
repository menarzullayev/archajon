// Idea 31: play in the browser with no sign-up, then the result is claimed by a connected person. Nothing is stored until the claim.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signGuestToken, verifyGuestToken } from '../src/guest-token.ts';
import { call, CORRECT, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { signedHeaders } from './matrix.ts';

const KEY = randomBytes(32);
const KEY_B64 = KEY.toString('base64');
const NOW = () => Math.floor(Date.now() / 1000);
const WRONG = CORRECT.map((c) => (c + 1) % 4);
const IP = { 'cf-connecting-ip': '198.51.100.7' };

let env: Env; let owner: string; let friend: string; let treeId: string;
beforeAll(async () => { env = await makeEnv({ GUEST_TOKEN_KEY: KEY_B64 }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env);
  owner = await mkUser(env, 1, 'Owner');
  friend = await mkUser(env, 2, 'Friend');
  treeId = await mkTree(env, owner);
});

describe('guest token (pure)', () => {
  const tree = '11111111-2222-4333-8444-555555555555';
  const answers = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];
  it('round-trips and fits the start parameter', () => {
    const t = signGuestToken(KEY, tree, answers, NOW());
    expect(t.length).toBeLessThanOrEqual(64);
    expect(verifyGuestToken(KEY, t, NOW())).toMatchObject({ treeId: tree, answers });
  });
  it('a changed character, another key or an expired token is refused', () => {
    const t = signGuestToken(KEY, tree, answers, NOW());
    const flipped = (t[0] === 'A' ? 'B' : 'A') + t.slice(1);
    expect(verifyGuestToken(KEY, flipped, NOW())).toBeNull();
    expect(verifyGuestToken(randomBytes(32), t, NOW())).toBeNull();
    expect(verifyGuestToken(KEY, t, NOW() + 25 * 3600)).toBeNull();
    expect(verifyGuestToken(KEY, t.slice(0, -1), NOW())).toBeNull();
  });
  it('the answers cannot be edited to raise the score: the MAC covers them', () => {
    const t = signGuestToken(KEY, tree, answers, NOW());
    const raw = Buffer.from(t, 'base64url');
    raw[16] = (raw[16]! + 1) % 4;   // change one answer inside the body, MAC kept
    expect(verifyGuestToken(KEY, raw.toString('base64url'), NOW())).toBeNull();
  });
  it('bad answers are refused when issuing', () => {
    expect(() => signGuestToken(KEY, tree, [0, 1], NOW())).toThrow();
    expect(() => signGuestToken(KEY, tree, [...answers.slice(0, 9), 4], NOW())).toThrow();
  });
});

describe('guest play', () => {
  it('the questions show no correct answers and scoring stores nothing', async () => {
    const q = await call(env, 'GET', `/v1/guest/trees/${treeId}`, { headers: IP });
    expect(q.status).toBe(200);
    expect(JSON.stringify(q.json)).not.toContain('correct');
    const s = await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: CORRECT } });
    expect(s.status).toBe(200);
    expect(s.json).toMatchObject({ score: 10 });
    expect(typeof s.json.token).toBe('string');
    const [n] = await env.admin<{ n: number }[]>`select count(*)::int as n from core.guesses`;
    const [m] = await env.admin<{ n: number }[]>`select count(*)::int as n from core.guest_tokens_used`;
    expect([n!.n, m!.n]).toEqual([0, 0]);
  });
  it('a connected person claims the result once; the answer lands on the tree, the second claim is refused', async () => {
    const s = await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: CORRECT } });
    const claim = await call(env, 'POST', '/v1/me/guest-claim', { token: friend, body: { token: s.json.token, displayName: 'Gost' } });
    expect(claim.status).toBe(201);
    expect(claim.json).toMatchObject({ treeId, score: 10 });
    const again = await call(env, 'POST', '/v1/me/guest-claim', { token: friend, body: { token: s.json.token, displayName: 'Gost' } });
    expect(again.status).toBe(409);
    const [row] = await env.admin<{ n: number }[]>`select count(*)::int as n from core.guesses where tree_id = ${treeId}`;
    expect(row!.n).toBe(1);
  });
  it('a tampered token is refused and burns nothing', async () => {
    const s = await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: WRONG } });
    // the first character is changed to another one (a token that already starts with 'A' would not change at all)
    const first = s.json.token[0] === 'A' ? 'B' : 'A';
    const bad = await call(env, 'POST', '/v1/me/guest-claim', { token: friend, body: { token: `${first}${s.json.token.slice(1)}`, displayName: 'G' } });
    expect(bad.status).toBe(400);
    const ok = await call(env, 'POST', '/v1/me/guest-claim', { token: friend, body: { token: s.json.token, displayName: 'G' } });
    expect(ok.status).toBe(201);
  });
  it('a closed tree and an own tree refuse the claim and leave the token usable', async () => {
    const s = await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: CORRECT } });
    const own = await call(env, 'POST', '/v1/me/guest-claim', { token: owner, body: { token: s.json.token, displayName: 'O' } });
    expect(own.status).toBe(403);
    await call(env, 'PUT', `/v1/trees/${treeId}/visibility`, { token: owner, body: { visibility: 'closed' } });
    const closed = await call(env, 'POST', '/v1/me/guest-claim', { token: friend, body: { token: s.json.token, displayName: 'G' } });
    expect(closed.status).toBe(403);
    await call(env, 'PUT', `/v1/trees/${treeId}/visibility`, { token: owner, body: { visibility: 'link' } });
    const ok = await call(env, 'POST', '/v1/me/guest-claim', { token: friend, body: { token: s.json.token, displayName: 'G' } });
    expect(ok.status).toBe(201);
  });
  it('scoring is limited per client and tree, so answers cannot be found by trying', async () => {
    for (let i = 0; i < 3; i++) expect((await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: WRONG } })).status).toBe(200);
    expect((await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: WRONG } })).status).toBe(429);
  });
  it('the routes answer 404 when GUEST_TOKEN_KEY is not set', async () => {
    const off = await makeEnv({});
    try {
      expect((await call(off, 'GET', `/v1/guest/trees/${treeId}`, { headers: IP })).status).toBe(404);
    } finally { await off.close(); }
  });
  it('the browser page: strict CSP with a nonce, no framework, the script parses, and it is 404 when the key is unset', async () => {
    const r = await env.app.request(`/play/${treeId}`, { headers: IP });
    expect(r.status).toBe(200);
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src 'nonce-[^']+'/);
    expect(csp).not.toContain('unsafe-inline');
    const html = await r.text();
    const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)![1]!;
    expect(() => new Function(script)).not.toThrow();
    expect(script).not.toContain('innerHTML');
    const off = await makeEnv({});
    try { expect((await off.app.request(`/play/${treeId}`)).status).toBe(404); } finally { await off.close(); }
  });
  it('the bot reads the owner name of a token through the signed internal route; a bad, expired or foreign token and a hidden name read as none', async () => {
    const key = Buffer.from(KEY_B64, 'base64');
    const s = await call(env, 'POST', `/v1/guest/trees/${treeId}/score`, { headers: IP, body: { answers: CORRECT } });
    const get = (tok: string) => call(env, 'GET', `/internal/guest-trees/${tok}`, { headers: signedHeaders('', { nowMs: env.clock.ms }) });
    const ok = await get(s.json.token);
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ treeId, title: 'Mening archam', ownerName: 'Owner' });
    expect((await get(signGuestToken(key, treeId, CORRECT, Math.floor(Date.now() / 1000) - 3 * 86400))).status).toBe(404);
    expect((await get(s.json.token.slice(0, -1) + (s.json.token.endsWith('A') ? 'B' : 'A'))).status).toBe(404);
    expect((await call(env, 'GET', `/internal/guest-trees/${s.json.token}`)).status).toBe(401);   // no signature, no answer
    await env.admin`insert into core.user_settings(user_id, show_name_publicly) values (1, false) on conflict (user_id) do update set show_name_publicly = false`;
    expect((await get(s.json.token)).json).toMatchObject({ ownerName: null });
  });
});
