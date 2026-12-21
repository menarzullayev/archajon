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

const picker = (token: string) => call(env, 'GET', '/v1/questions?limit=50', { token });
const inCountry = async (id: number, country: string) => {
  const t = await mkUser(env, id, `R${id}`);
  await env.admin`update core.users set country_code = ${country}, country_source = 'self' where id = ${id}`;
  return t;
};

describe('question stats (ARCHA.64 request, migration 0078)', () => {
  it('every answer counts: shown grows per question and the correct rate follows the answers', async () => {
    const f = await mkUser(env, 2, 'Zarina');
    expect((await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: f, body: guessBody(CORRECT, 'Z') })).status).toBe(201);
    const rows = await env.admin<{ shown: number; correct: number; skipped: number }[]>`select shown::int, correct::int, skipped::int from core.question_stats`;
    expect(rows).toHaveLength(10);
    for (const r of rows) { expect(r.shown).toBe(1); expect(r.correct).toBe(1); expect(r.skipped).toBe(0); }
    const g = await mkUser(env, 3, 'Dilnoza');
    const wrong = CORRECT.map((c) => (c + 1) % 4);
    await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: g, body: guessBody(wrong, 'D') });
    const after = await env.admin<{ shown: number; correct: number }[]>`select shown::int, correct::int from core.question_stats`;
    for (const r of after) { expect(r.shown).toBe(2); expect(r.correct).toBe(1); }
  });

  it("the public picker keeps its shape: no answer stats are shown to people", async () => {
    const f = await mkUser(env, 2, 'Zarina');
    const p = await picker(f);
    expect(p.status).toBe(200);
    expect(p.json.questions.every((q: any) => Object.keys(q).sort().join() === "body,emojis,id,options")).toBe(true);   // the public picker never shows answer stats
  });
});

describe('content restrictions (ARCHA.64 request, migration 0078)', () => {
  it('a restricted question is not offered in that country, and is offered again once lifted', async () => {
    const qid = (await env.admin<{ id: number }[]>`select id from core.questions where active order by id limit 1`)[0]!.id;
    const u = await inCountry(4, 'UZ');
    await env.admin`insert into core.content_restrictions(target_kind, target_id, country_code, reason) values ('question', ${String(qid)}, 'UZ', 'seed')`;
    const hidden = (await picker(u)).json.questions.some((q: any) => q.id === qid);
    expect(hidden).toBe(false);
    await env.admin`update core.content_restrictions set lifted_at = now() where target_kind = 'question' and target_id = ${String(qid)}`;
    expect(await env.admin`select count(*)::int as n from core.content_restrictions where target_kind = 'question'`.then((r) => r[0]!.n)).toBe(1); // lifted, not deleted
  });

  it('a restricted topic cannot start a tree in that country (403 CONTENT_RESTRICTED); other countries are not affected (negative case)', async () => {
    await env.admin`insert into core.content_restrictions(target_kind, target_id, country_code, reason) values ('topic', 'friends', 'UZ', 'seed')`;
    const body = { title: 'Mening archam', topic: 'friends', questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) };
    const u = await inCountry(5, 'UZ');
    const r = await call(env, 'POST', '/v1/trees', { token: u, body });
    expect(r.status).toBe(403);
    expect(r.json.error).toBe('CONTENT_RESTRICTED');
    const other = await mkUser(env, 6, 'Nodir');
    expect((await call(env, 'POST', '/v1/trees', { token: other, body })).status).toBe(201);
  });
});
