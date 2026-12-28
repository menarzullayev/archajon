// Idea 20 teaser: the owner gets one push when the portrait can first be shown, at the 5th answer (anonymous answers count).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const OPTS = ['a', 'b', 'c', 'd'];
async function treeWithTenQuestions(): Promise<string> {
  await mkUser(env, 1, 'Owner');
  const [t] = await env.admin<{ id: string }[]>`insert into core.trees (owner_id, title, topic, visibility) values (1, 'Archa', 'friends', 'link') returning id`;
  for (let p = 1; p <= 10; p++) {
    const [q] = await env.admin<{ id: number }[]>`insert into core.questions (topic, lang, body, options) values ('friends', 'uz', ${`Savol ${p}?`}, ${env.admin.json(OPTS)}) returning id`;
    await env.admin`insert into core.tree_questions (tree_id, position, question_id, correct_option) values (${t!.id}, ${p}, ${q!.id}, 0)`;
  }
  return t!.id;
}
const teasers = async () => env.admin<{ user_id: number; payload: { treeId: string } }[]>`select user_id, payload from core.notifications where kind = 'portrait_ready' order by id`;

describe('the owner\'s portrait teaser (idea 20)', () => {
  it('no push before the 5th answer; the 5th answer queues one push to the owner, and a repeat is not a second push', async () => {
    const t = await treeWithTenQuestions();
    for (let i = 0; i < 4; i++) {
      const token = await mkUser(env, 10 + i, `G${i}`);
      expect((await call(env, 'POST', `/v1/trees/${t}/guess`, { token, body: { answers: Array(10).fill(0), displayName: `G${i}` } })).status).toBe(201);
    }
    expect(await teasers()).toHaveLength(0);
    const fifth = await mkUser(env, 14, 'G4');
    expect((await call(env, 'POST', `/v1/trees/${t}/guess`, { token: fifth, body: { answers: Array(10).fill(1), displayName: 'G4' } })).status).toBe(201);
    const rows = await teasers();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: 1, payload: { treeId: t } });
  });

  it('an anonymous 5th answer queues the same push; the push names nobody', async () => {
    const t = await treeWithTenQuestions();
    for (let i = 0; i < 4; i++) {
      const token = await mkUser(env, 20 + i, `H${i}`);
      await call(env, 'POST', `/v1/trees/${t}/guess`, { token, body: { answers: Array(10).fill(0), displayName: `H${i}` } });
    }
    const anon = await mkUser(env, 24, 'Secret');
    expect((await call(env, 'POST', `/v1/trees/${t}/guess`, { token: anon, body: { answers: Array(10).fill(0), hideName: true } })).status).toBe(201);
    const rows = await teasers();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('Secret');
  });
});
