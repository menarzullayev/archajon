// Idea 20: the friends' portrait of the owner: owner only; nothing under 5 answers; aggregates only. No per-question share or count, so
// the named friends' known totals cannot be subtracted to one anonymous friend's answers (the attack the tests below try).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

let OWNER = '';
let OTHER = '';
const tokenFor = (id: number) => (id === 1 ? OWNER : OTHER);
const OPTS = ['a', 'b', 'c', 'd'];
type Portrait = { ready: boolean; answers: number; need?: number; overall?: string; questions?: { position: number; ownerOption: number; friendsTopOption: number }[] };

/** the owner (1) with a tree of two questions: question 1 correct option 1, question 2 correct option 0 */
async function setup(): Promise<string> {
  OWNER = await mkUser(env, 1, 'Owner');
  OTHER = await mkUser(env, 2, 'Other');
  const [q1] = await env.admin<{ id: number }[]>`insert into core.questions (topic, lang, body, options) values ('friends', 'uz', 'Savol bir?', ${env.admin.json(OPTS)}) returning id`;
  const [q2] = await env.admin<{ id: number }[]>`insert into core.questions (topic, lang, body, options) values ('friends', 'uz', 'Savol ikki?', ${env.admin.json(OPTS)}) returning id`;
  const [t] = await env.admin<{ id: string }[]>`insert into core.trees (owner_id, title, topic, visibility) values (1, 'Archa', 'friends', 'link') returning id`;
  await env.admin`insert into core.tree_questions (tree_id, position, question_id, correct_option) values (${t!.id}, 1, ${q1!.id}, 1), (${t!.id}, 2, ${q2!.id}, 0)`;
  return t!.id;
}
async function guess(treeId: string, by: number, answers: number[], name = 'SECRET-NAME', hidden = false): Promise<void> {
  await env.admin`insert into core.users (id, first_name) values (${by}, 'G') on conflict do nothing`;
  await env.admin`insert into core.guesses (tree_id, guesser_id, display_name, name_hidden, score, answers) values (${treeId}, ${by}, ${name}, ${hidden}, 1, ${env.admin.json(answers)})`;
}
const portrait = async (treeId: string, token: string) => (await call(env, 'GET', `/v1/trees/${treeId}/portrait`, { token })).json as Portrait;

describe('GET /v1/trees/:id/portrait (idea 20)', () => {
  it('under 5 answers: nothing about the friends is shown, only how many there are', async () => {
    const t = await setup();
    for (const [i, a] of [[1, 3], [1, 3], [2, 0], [1, 1]].entries()) await guess(t, 10 + i, a);
    expect(await portrait(t, tokenFor(1))).toEqual({ ready: false, answers: 4, need: 5 });
  });

  it('5 answers: the most common pick per question and one overall bucket; no share or count per question', async () => {
    const t = await setup();
    await guess(t, 10, [1, 3]); await guess(t, 11, [1, 3]); await guess(t, 12, [2, 0]); await guess(t, 13, [1, 0]); await guess(t, 14, [1, 3]);
    const r = await portrait(t, tokenFor(1));
    expect(r).toMatchObject({ ready: true, answers: 5 });
    const [q1, q2] = r.questions!;
    expect(q1).toMatchObject({ ownerOption: 1, friendsTopOption: 1 });   // option 1 is the most common on Q1
    expect(q2).toMatchObject({ ownerOption: 0, friendsTopOption: 3 });   // option 3 is the most common on Q2 (3 picks)
    expect(JSON.stringify(r)).not.toMatch(/sharePct|"matched"|"count"/);
    expect(['majority', 'half', 'minority']).toContain(r.overall);
  });

  it('the overall bucket: most answers match the owner -> majority; few -> minority', async () => {
    const t = await setup();
    for (let i = 0; i < 5; i++) await guess(t, 10 + i, [1, 0]);   // all 10 of 10 match the owner
    expect((await portrait(t, tokenFor(1))).overall).toBe('majority');
    await env.admin`delete from core.guesses where tree_id = ${t}`;
    for (let i = 0; i < 5; i++) await guess(t, 30 + i, [2, 3]);   // none matches
    expect((await portrait(t, tokenFor(1))).overall).toBe('minority');
  });

  it('anonymity: no friend\'s name, id or answer list leaves the server', async () => {
    const t = await setup();
    await guess(t, 10, [1, 3], 'SECRET-ONE'); await guess(t, 11, [1, 3], 'SECRET-TWO'); await guess(t, 12, [2, 0], 'SECRET-THREE');
    await guess(t, 13, [1, 0], 'SECRET-FOUR'); await guess(t, 14, [0, 0], 'SECRET-FIVE');
    const text = JSON.stringify(await portrait(t, tokenFor(1)));
    for (const s of ['SECRET-ONE', 'SECRET-TWO', 'SECRET-THREE', 'SECRET-FOUR', 'SECRET-FIVE', '"answers":[']) expect(text).not.toContain(s);
  });

  it('anonymous answers count toward the 5 but are never identified', async () => {
    const t = await setup();
    await env.admin`insert into core.users (id, first_name) values (20, 'Hidden') on conflict do nothing`;
    await guess(t, 20, [1, 3], 'Hidden', true);
    for (const id of [21, 22, 23, 24]) await guess(t, id, [1, 3]);
    const r = await portrait(t, tokenFor(1));
    expect(r).toMatchObject({ ready: true, answers: 5 });
    expect(JSON.stringify(r)).not.toContain('Hidden');
  });

  it('subtraction attack: named 10/10 and 0/10 friends are known to the owner; the anonymous friends\' answers cannot be recovered', async () => {
    // worlds that differ ONLY in the anonymous friends' answers, and keep each question's most common pick and the overall bucket
    const tree = await setup();
    const build = async (anon: number[][]) => {
      const t = tree;
      await env.admin`delete from core.guesses where tree_id = ${t}`;
      await guess(t, 10, [1, 0], 'NAMED-10OF10');   // named, known to the owner: all ten match
      await guess(t, 11, [0, 1], 'NAMED-0OF10');    // named, known to the owner: none matches
      for (const [i, a] of anon.entries()) await guess(t, 20 + i, a, 'ANON');
      return portrait(t, tokenFor(1));
    };
    const worldA = await build([[1, 3], [1, 3], [2, 0]]);   // anonymous: Q1 matches for 2 of 3, Q2 for 0 of 3
    const worldB = await build([[1, 0], [1, 3], [2, 1]]);   // different anonymous answers, the same top picks (1, 0) and the same bucket (half)
    expect(worldA.questions).toEqual(worldB.questions);
    expect(worldA.overall).toBe(worldB.overall);
    // and the output has no room for per-question numbers that would show the difference
    expect(JSON.stringify(worldA)).not.toMatch(/\d+%|"sharePct"/);
  });

  it('only the owner sees it: another person is refused; an unknown tree is not found', async () => {
    const t = await setup();
    for (let i = 0; i < 5; i++) await guess(t, 10 + i, [1, 3]);
    expect((await call(env, 'GET', `/v1/trees/${t}/portrait`, { token: tokenFor(2) })).json).toEqual({ error: 'NOT_OWNER' });
    expect((await call(env, 'GET', '/v1/trees/00000000-0000-4000-8000-000000000000/portrait', { token: tokenFor(1) })).status).toBe(404);
  });
});
