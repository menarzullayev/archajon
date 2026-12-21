// Anonymous letters never give hints (the owner's rule: friends write honestly because they are anonymous). Negative tests for every path:
// the tree letter list (sealed letters), the box summary, the link letter list, and the push that tells the owner about a letter.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string, hidden: string, open: string, tree: string;
const BODY = 'Yangi yilingiz muborak bo\'lsin ota onajon sog\'lik baxt omad uyda tinchlik';
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  hidden = await mkUser(env, 2, 'Zafar');
  open = await mkUser(env, 3, 'Sardor');
  tree = await mkTree(env, owner);
});

const post = (token: string, body: string) => call(env, 'POST', `/v1/trees/${tree}/letters`, { token, body: { body } });
const guessAs = (token: string, hideName: boolean) => call(env, 'POST', `/v1/trees/${tree}/guess`, { token, body: { answers: CORRECT, displayName: 'Zafar', hideName } });
/** a closed letter written long ago: the hint words grow with the age, so an old letter has words to give */
const aged = async (id: number) => env.admin`update core.letters set created_at = now() - interval '90 days' where id = ${id}`;
const inboxLetter = async (token = owner) => ((await call(env, 'GET', '/v1/trees/me/letters', { token })).json as { letters: { hintLetter: string | null; hintWords: string[] }[] }).letters[0]!;

describe('tree letters: a hidden author gives no hint (sealed letters included)', () => {
  it('control: a named author of an old sealed letter gives words', async () => {
    await guessAs(open, false);
    const r = await post(open, BODY);
    await aged(r.json.id as number);
    expect((await inboxLetter()).hintWords.length).toBeGreaterThan(0);
  });

  it('a hidden author of an old sealed letter: no first letter and no words in the list', async () => {
    await guessAs(hidden, true);
    const r = await post(hidden, BODY);
    await aged(r.json.id as number);
    const l = await inboxLetter();
    expect(l.hintLetter).toBeNull();
    expect(l.hintWords).toEqual([]);
  });

  it('a name hidden AFTER the letter was written also gives no hint', async () => {
    await guessAs(hidden, false);
    const r = await post(hidden, BODY);
    await aged(r.json.id as number);
    await env.admin`update core.guesses set name_hidden = true where tree_id = ${tree} and guesser_id = (select id from core.users where first_name = 'Zafar')`;
    const l = await inboxLetter();
    expect(l.hintLetter).toBeNull();
    expect(l.hintWords).toEqual([]);
  });

  it('the box summary: the newest closed letter of a hidden author gives no words', async () => {
    await guessAs(hidden, true);
    const r = await post(hidden, BODY);
    await aged(r.json.id as number);
    const s = (await call(env, 'GET', '/v1/letters/status', { token: owner })).json as { latestHint: { letter: string | null; words: string[] } | null };
    expect(s.latestHint).toEqual({ letter: null, words: [] });
  });
});

describe('link letters: an anonymous one gives no words', () => {
  const link = async (code: string, anonymous: boolean) => env.admin`insert into core.link_letters (code, author_id, body, anonymous, recipient_id, claimed_at, opens_at, expires_at)
    values (${code}, ${Number((await env.admin`select id from core.users where first_name = 'Zafar'`)[0]!.id)}, ${BODY}, ${anonymous}, ${Number((await env.admin`select id from core.users where first_name = 'Sardor'`)[0]!.id)}, now() - interval '90 days', now() + interval '5 days', now() + interval '30 days')`;
  const received = async () => ((await call(env, 'GET', '/v1/link-letters', { token: open })).json as { received: { hintLetter?: string | null; hintWords?: string[] }[] }).received[0]!;

  it('control: a named link letter gives words', async () => {
    await link('NAMEDLETTER00001', false);
    expect((await received()).hintWords!.length).toBeGreaterThan(0);
  });

  it('an anonymous link letter, sealed: no first letter and no words', async () => {
    await env.admin`delete from core.link_letters where code = 'NAMEDLETTER00001'`;
    await link('ANONLETTER000001', true);
    const r = await received();
    expect(r.hintLetter ?? null).toBeNull();
    expect(r.hintWords).toEqual([]);
  });
});

describe('the push that tells the owner about a letter', () => {
  it('a hidden author: the letter_received push carries no hint letter', async () => {
    await guessAs(hidden, true);
    await post(hidden, BODY);
    const rows = await env.admin<{ payload: Record<string, unknown> }[]>`select payload from core.notifications where kind = 'letter_received' order by id`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload.hint ?? null).toBeNull();
  });
});
