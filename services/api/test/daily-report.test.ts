// W4 (ARCHA.47): core.daily_report(), the aggregate behind the owner's daily report (inbox.summary.report). Counts only; test accounts are NOT excluded (ARCHA.46).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeEnv, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await env.admin`truncate core.user_sources, core.source_purchases cascade`; });

const rep = async () => (await env.admin<{ r: any }[]>`select core.daily_report() as r`)[0]!.r;
const user = (id: number, name = 'U' + id, ago = '0 minutes') => env.admin`insert into core.users(id, first_name, created_at) values (${id}, ${name}, now() - ${ago}::interval)`;
const tree = async (owner: number, ago = '0 minutes') => (await env.admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic, created_at) values (${owner}, 't', 'friends', now() - ${ago}::interval) returning id`)[0]!.id;
const guess = (t: string, by: number, ago = '0 minutes') => env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values (${t}, ${by}, 'x', 5, '[]', now() - ${ago}::interval)`;

describe('core.daily_report()', () => {
  it('an empty database reports zeros and no sources', async () => {
    const r = await rep();
    expect(r.users).toEqual({ total: 0, h24: 0 }); expect(r.active).toEqual({ total: 0, h24: 0, twoDays: 0 }); expect(r.sources).toEqual([]);
    expect(r.wishes).toMatchObject({ written: 0, pending: 0, opened: 0, pushSent: 0 });
  });

  it('counts users, trees, guesses for the last 24 hours and in total; deleted trees and guesses are not counted', async () => {
    await user(1, 'A', '3 days'); await user(2); await user(3);
    const t1 = await tree(1, '3 days'), t2 = await tree(2);
    await guess(t1, 2, '2 days'); await guess(t1, 3); await guess(t2, 1);
    const gone = await tree(3); await env.admin`update core.trees set deleted_at = now() where id = ${gone}`;
    await env.admin`update core.guesses set deleted_at = now() where guesser_id = 1`;
    const r = await rep();
    expect(r.users).toEqual({ total: 3, h24: 2 }); expect(r.trees).toEqual({ total: 2, h24: 1 }); expect(r.guesses).toEqual({ total: 2, h24: 1 });
  });

  it('active = did something (tree, guess, wish); "2+ days" needs two different Tashkent days; a person who only opened the app is not active', async () => {
    for (const id of [1, 2, 3, 4]) await user(id);
    const t1 = await tree(1, '5 days');          // user 1: a tree 5 days ago ...
    await guess(t1, 1, '1 minute');             // ... and a guess now: 2 days, active today
    await guess(t1, 2, '1 minute');             // user 2: one action, today only
    await guess(t1, 3, '10 days');              // user 3: one action long ago
    const r = await rep();
    expect(r.active).toEqual({ total: 3, h24: 2, twoDays: 1 });
  });

  it('wishes: written / pending / opened and the state of the opening pushes', async () => {
    await user(1); await user(2); const t = await tree(1);
    for (const [at, when] of [['+1 day', '1 day'], ['+2 days', '1 day'], ['-1 hour', '1 hour']] as const) await env.admin`insert into core.letters(tree_id, author_id, body, opens_at, created_at) values (${t}, 2, 'x', now() + ${at}::interval, now() - ${when}::interval)`;
    for (const [i, st] of ['sent', 'sent', 'pending', 'failed', 'blocked'].entries()) await env.admin`insert into core.notifications(user_id, kind, dedupe_key, status) values (1, 'letters_opened', ${'letters_opened:' + (2020 + i)}, ${st})`;
    const w = (await rep()).wishes;
    expect(w).toMatchObject({ written: 3, pending: 2, opened: 1, pushSent: 2, pushWaiting: 1, pushFailed: 2 });
  });

  it('groups by source: beta_ codes first, people without a source as "-", purchases without refunded ones; the JSON holds no names', async () => {
    await user(1, 'Secretname'); await user(2, 'Other', '3 days'); await user(3); await user(4);
    await env.admin`select core.record_source(1, 'beta_anna')`; await env.admin`select core.record_source(2, 'beta_anna')`; await env.admin`select core.record_source(3, 'yt_x')`;
    await tree(1); await tree(3);
    await env.admin`insert into core.source_purchases(charge_id, user_id, stars, paid_at, refunded_at) values ('ch-1', 1, 19, now(), null), ('ch-2', 1, 19, now(), now())`;
    const r = await rep();
    expect(r.sources).toEqual([
      { source: 'beta_anna', users: 2, users24: 1, trees: 1, guesses: 0, purchases: 1 },
      { source: '-', users: 1, users24: 1, trees: 0, guesses: 0, purchases: 0 },
      { source: 'yt_x', users: 1, users24: 1, trees: 1, guesses: 0, purchases: 0 },
    ].sort((a, b) => (b.source.startsWith('beta_') ? 1 : 0) - (a.source.startsWith('beta_') ? 1 : 0) || b.users - a.users || (a.source < b.source ? -1 : 1)));
    expect(JSON.stringify(r)).not.toContain('Secretname');
  });

  it('errors: failed notifications of the last 24 hours only', async () => {
    await user(1);
    await env.admin`insert into core.notifications(user_id, kind, dedupe_key, status, created_at) values (1, 'export_ready', 'fail-a1', 'failed', now()), (1, 'export_ready', 'fail-a2', 'failed', now() - interval '3 days'), (1, 'export_ready', 'fail-a3', 'sent', now())`;
    expect((await rep()).errors.notificationsFailed24h).toBe(1);
  });
});
