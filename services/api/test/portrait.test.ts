// Idea 20: the friends' portrait of the owner: owner only, nothing under 3 answers, aggregates only (no name, no person's answers).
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
async function guess(treeId: string, by: number, answers: number[], name = 'SECRET-NAME'): Promise<void> {
  await env.admin`insert into core.users (id, first_name) values (${by}, 'G') on conflict do nothing`;
  await env.admin`insert into core.guesses (tree_id, guesser_id, display_name, score, answers) values (${treeId}, ${by}, ${name}, 1, ${env.admin.json(answers)})`;
}
const portrait = (treeId: string, token: string) => call(env, 'GET', `/v1/trees/${treeId}/portrait`, { token });

describe('GET /v1/trees/:id/portrait (idea 20)', () => {
  it('under 3 answers: nothing about the friends is shown, only how many there are', async () => {
    const t = await setup();
    await guess(t, 10, [1, 3]);
    await guess(t, 11, [1, 3]);
    const r = await portrait(t, tokenFor(1));
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ready: false, answers: 2, need: 3 });
  });

  it('3 answers: per question the share who matched the owner and the friends\' most common pick', async () => {
    const t = await setup();
    await guess(t, 10, [1, 3]);
    await guess(t, 11, [1, 3]);
    await guess(t, 12, [2, 0]);
    const r = await portrait(t, tokenFor(1));
    expect(r.json).toMatchObject({ ready: true, answers: 3 });
    const [q1, q2] = (r.json as { questions: { ownerOption: number; friendsTopOption: number; sharePct: number }[] }).questions;
    expect(q1).toMatchObject({ ownerOption: 1, friendsTopOption: 1, sharePct: 67 });   // 2 of 3 matched option 1; option 1 is the most common
    expect(q2).toMatchObject({ ownerOption: 0, friendsTopOption: 3, sharePct: 33 });   // 1 of 3 matched option 0; option 3 is the most common (2 picks)
  });

  it('anonymity: no friend\'s name, id or answer list leaves the server (only the aggregates)', async () => {
    const t = await setup();
    await guess(t, 10, [1, 3], 'SECRET-ONE');
    await guess(t, 11, [1, 3], 'SECRET-TWO');
    await guess(t, 12, [2, 0], 'SECRET-THREE');
    const text = JSON.stringify((await portrait(t, tokenFor(1))).json);
    for (const s of ['SECRET-ONE', 'SECRET-TWO', 'SECRET-THREE', '10', '11', '12']) expect(text).not.toContain(s);
    expect(text).not.toContain('"answers":[');
  });

  it('anonymous answers count toward the 3 but are never identified', async () => {
    const t = await setup();
    await env.admin`insert into core.users (id, first_name) values (20, 'Hidden') on conflict do nothing`;
    await env.admin`insert into core.guesses (tree_id, guesser_id, display_name, name_hidden, score, answers) values (${t}, 20, 'Hidden', true, 1, ${env.admin.json([1, 3])})`;
    await guess(t, 21, [1, 3]);
    await guess(t, 22, [1, 3]);
    const r = await portrait(t, tokenFor(1));
    expect(r.json).toMatchObject({ ready: true, answers: 3 });
    expect(JSON.stringify(r.json)).not.toContain('Hidden');
  });

  it('only the owner sees it: another person is refused; an unknown tree is not found', async () => {
    const t = await setup();
    await guess(t, 10, [1, 3]); await guess(t, 11, [1, 3]); await guess(t, 12, [1, 3]);
    expect((await portrait(t, tokenFor(2))).json).toEqual({ error: 'NOT_OWNER' });
    expect((await portrait('00000000-0000-4000-8000-000000000000', tokenFor(1))).status).toBe(404);
  });
});
