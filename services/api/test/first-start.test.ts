import { LOAD_TEST_MIN_USER_ID } from '@archajon/shared';
import { playersReader } from '../src/public-stats.ts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FUNNEL_EVENT_NAMES } from '@archajon/shared';
import { funnelHash } from '../src/funnel.ts';
import { call, login, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

const PEPPER = 'funnel-pepper-0123456789-0123456789-abcdef';
let env: Env, noPepper: Env;
beforeAll(async () => { env = await makeEnv({ ANON_PEPPER: PEPPER }); noPepper = await makeEnv(); });
afterAll(async () => { await env.close(); await noPepper.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); await env.admin`truncate analytics.events`; });

const events = async (name?: string) => env.admin<{ name: string; user_hash: string; props: unknown }[]>`select name, user_hash, props from analytics.events ${name ? env.admin`where name = ${name}` : env.admin``} order by id`;

describe('ARCHA.32: what the bot may ask about a person (GET /internal/users/:id/status)', () => {
  it('a person who never opened the Mini App has no account: the call does NOT create one', async () => {
    const r = await internalCall(env, 'GET', '/internal/users/777/status');
    expect([r.status, r.json]).toEqual([200, { exists: false, banned: false, language: null, notificationsOn: true, timezone: null, draftAnswered: null }]);
    expect((await env.admin`select count(*)::int as n from core.users where id = 777`)[0]!.n).toBe(0);
  });
  it('reports ban, language and the notification switch of an existing person', async () => {
    await mkUser(env, 31);
    expect((await internalCall(env, 'GET', '/internal/users/31/status')).json).toEqual({ exists: true, banned: false, language: 'uz', notificationsOn: true, timezone: 'Asia/Tashkent', draftAnswered: null });
    await env.admin`update core.users set banned_at = now(), language_code = 'ru' where id = 31`;
    await env.admin`insert into core.user_settings(user_id, notify_all) values (31, false)`;
    expect((await internalCall(env, 'GET', '/internal/users/31/status')).json).toEqual({ exists: true, banned: true, language: 'ru', notificationsOn: false, timezone: 'Asia/Tashkent', draftAnswered: null });
  });
  it('a deleted account counts as not existing; an invalid id is 400', async () => {
    await mkUser(env, 32);
    await env.admin`update core.users set deleted_at = now() where id = 32`;
    expect((await internalCall(env, 'GET', '/internal/users/32/status')).json.exists).toBe(false);
    for (const bad of ['0', '-5', 'abc', '1.5']) expect((await internalCall(env, 'GET', `/internal/users/${bad}/status`)).status, bad).toBe(400);
  });
});

describe('ARCHA.32: language and /stop reach the account, and only an existing one', () => {
  it('POST language: updates users and user_settings, kk/tg only users (user_settings.language is a foreign key), unknown language is 400', async () => {
    await mkUser(env, 33);
    await env.admin`insert into core.user_settings(user_id) values (33)`;
    expect((await internalCall(env, 'POST', '/internal/users/33/language', { lang: 'ru' })).json).toEqual({ updated: true });
    expect(await env.admin`select u.language_code, s.language from core.users u join core.user_settings s on s.user_id = u.id where u.id = 33`).toMatchObject([{ language_code: 'ru', language: 'ru' }]);
    expect((await internalCall(env, 'POST', '/internal/users/33/language', { lang: 'tg' })).json).toEqual({ updated: true });
    expect((await env.admin`select language_code from core.users where id = 33`)[0]!.language_code).toBe('tg');
    for (const body of [{ lang: 'xx' }, {}, { lang: 'ru', extra: 1 }]) expect((await internalCall(env, 'POST', '/internal/users/33/language', body)).status, JSON.stringify(body)).toBe(400);
  });
  it('POST language for a person without an account: updated=false and nothing is created', async () => {
    expect((await internalCall(env, 'POST', '/internal/users/778/language', { lang: 'en' })).json).toEqual({ updated: false });
    expect((await env.admin`select count(*)::int as n from core.users where id = 778`)[0]!.n).toBe(0);
  });
  it('POST notifications: off and on; the settings row keeps the language of the person; no account = updated=false', async () => {
    await mkUser(env, 34);
    await env.admin`update core.users set language_code = 'ru' where id = 34`;
    expect((await internalCall(env, 'POST', '/internal/users/34/notifications', { on: false })).json).toEqual({ updated: true });
    expect(await env.admin`select notify_all, language from core.user_settings where user_id = 34`).toMatchObject([{ notify_all: false, language: 'ru' }]);
    // the database honours it: no value notification is queued, a transactional one still is
    expect(await env.admin`select core.enqueue_notification(34, 'guess_received', '{}', 'off-1') as id`).toMatchObject([{ id: null }]);
    expect((await env.admin`select core.enqueue_notification(34, 'moderation_action', '{}', 'off-2', true) as id`)[0]!.id).not.toBeNull();
    expect((await internalCall(env, 'POST', '/internal/users/34/notifications', { on: true })).json).toEqual({ updated: true });
    expect((await env.admin`select core.enqueue_notification(34, 'guess_received', '{}', 'on-1') as id`)[0]!.id).not.toBeNull();
    expect((await internalCall(env, 'POST', '/internal/users/779/notifications', { on: false })).json).toEqual({ updated: false });
    expect((await env.admin`select count(*)::int as n from core.user_settings where user_id = 779`)[0]!.n).toBe(0);
    for (const body of [{}, { on: 'no' }, { on: false, x: 1 }]) expect((await internalCall(env, 'POST', '/internal/users/34/notifications', body)).status, JSON.stringify(body)).toBe(400);
  });
  it('the three writes need a valid signature', async () => {
    await mkUser(env, 35);
    for (const [path, body] of [['/internal/users/35/language', { lang: 'ru' }], ['/internal/users/35/notifications', { on: false }], ['/internal/funnel', { userId: 35, name: 'miniapp_opened', props: {} }]] as const) {
      expect((await call(env, 'POST', path, { body })).status, path).toBe(401);
      expect((await internalCall(env, 'POST', path, body, { key: 'wrong-key-wrong-key' })).status, path).toBe(401);
    }
    expect((await env.admin`select language_code from core.users where id = 35`)[0]!.language_code).toBe('uz');
  });
});

describe('ARCHA.32: funnel events carry no personal data', () => {
  it('start_pressed from the bot is stored under the versioned name with an anonymised id and only the allowed props', async () => {
    const r = await internalCall(env, 'POST', '/internal/funnel', { userId: 4242, name: 'start_pressed', props: { source: 'deep_link' } });
    expect(r.json).toEqual({ tracked: true });
    const [e, ...rest] = await events();
    expect(rest).toEqual([]);
    expect(e).toMatchObject({ name: 'start_pressed.v1', props: { source: 'deep_link' } });
    expect(e!.user_hash).toBe(funnelHash(PEPPER, 4242));
    expect(e!.user_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(e)).not.toContain('4242');
    expect(funnelHash(PEPPER, 4242)).not.toBe(funnelHash(PEPPER, 4243));
    expect(funnelHash('another-pepper-0123456789-0123456789-xx', 4242)).not.toBe(e!.user_hash);   // the pepper is what makes the id unguessable
  });
  it('every one of the eight events is accepted with a valid prop and refused with an unknown one (strict)', async () => {
    const good: Record<string, object> = { start_pressed: { source: 'plain' }, language_changed: { lang: 'ru' }, miniapp_opened: {}, consent_given: { kind: 'terms' }, age_band: { band: '18plus' }, tree_created: {}, first_share: {}, notifications_opt_out: {} };
    expect(Object.keys(good).sort()).toEqual([...FUNNEL_EVENT_NAMES].sort());
    for (const [name, props] of Object.entries(good)) {
      expect((await internalCall(env, 'POST', '/internal/funnel', { userId: 5, name, props })).json, name).toEqual({ tracked: true });
      expect((await internalCall(env, 'POST', '/internal/funnel', { userId: 5, name, props: { ...props, firstName: 'Ali' } })).status, `${name} with a name prop`).toBe(400);
    }
    expect((await events()).map((e) => e.name).sort()).toEqual(FUNNEL_EVENT_NAMES.map((n) => `${n}.v1`).sort());
  });
  it('an unknown event, bad props or a bad user id are refused and nothing is written', async () => {
    for (const body of [{ userId: 5, name: 'purchase', props: {} }, { userId: 5, name: 'start_pressed', props: { source: 'ad' } }, { userId: 0, name: 'miniapp_opened', props: {} }, { name: 'miniapp_opened' }, { userId: 5, name: '__proto__', props: {} }]) {
      expect((await internalCall(env, 'POST', '/internal/funnel', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await events()).toEqual([]);
  });
  it('without ANON_PEPPER nothing is written and the answer says so (the bot is not broken by it)', async () => {
    expect((await internalCall(noPepper, 'POST', '/internal/funnel', { userId: 5, name: 'miniapp_opened', props: {} })).json).toEqual({ tracked: false });
    expect(await events()).toEqual([]);
  });
});

describe('ARCHA.32: the API itself writes miniapp_opened and tree_created', () => {
  it('logging in writes miniapp_opened (every time), creating the tree writes tree_created once', async () => {
    const r = await login(env, { id: 51, first_name: 'Ali', language_code: 'uz' });
    expect(r.status).toBe(200);
    await login(env, { id: 51, first_name: 'Ali', language_code: 'uz' });
    expect((await events('miniapp_opened.v1')).map((e) => e.user_hash)).toEqual([funnelHash(PEPPER, 51), funnelHash(PEPPER, 51)]);
    await mkTree(env, r.token);
    expect((await events('tree_created.v1')).map((e) => e.user_hash)).toEqual([funnelHash(PEPPER, 51)]);
    expect((await call(env, 'POST', '/v1/trees', { token: r.token, body: { title: 'x', topic: 'friends', questions: [] } })).status).toBe(400);   // a refused tree is not an event
    expect(await events('tree_created.v1')).toHaveLength(1);
  });
  it('a failing analytics write never breaks the login (class name only is logged)', async () => {
    await env.admin`alter table analytics.events rename to events_off`;
    try {
      expect((await login(env, { id: 52, first_name: 'Ali' })).status).toBe(200);
    } finally { await env.admin`alter table analytics.events_off rename to events`; }
  });
  it('without ANON_PEPPER login and tree creation work and write nothing', async () => {
    const r = await login(noPepper, { id: 53, first_name: 'Ali' });
    expect(r.status).toBe(200);
    expect(await events()).toEqual([]);
  });
});

describe('ARCHA.32: the tree greeting names the owner only when the owner shows the name publicly', () => {
  it('ownerName is the first name; show_name_publicly=false hides it', async () => {
    const t = await mkUser(env, 61, 'Dilnoza');
    const treeId = await mkTree(env, t);
    expect((await internalCall(env, 'GET', `/internal/trees/${treeId}`)).json.ownerName).toBe('Dilnoza');
    await env.admin`insert into core.user_settings(user_id, show_name_publicly) values (61, false)`;
    expect((await internalCall(env, 'GET', `/internal/trees/${treeId}`)).json.ownerName).toBeNull();
  });
});

describe('ARCHA.57: what the bot may ask about the players and the time zone', () => {
  it('the status carries the stored device time zone (ARCHA.45) of the person', async () => {
    await mkUser(env, 41);
    await env.admin`update core.users set timezone = 'Asia/Tashkent' where id = 41`;
    expect((await internalCall(env, 'GET', '/internal/users/41/status')).json).toMatchObject({ exists: true, timezone: 'Asia/Tashkent' });
  });
  it('GET /internal/stats/players counts personal trees that are not deleted: not group trees, not deleted ones, not accounts without a tree', async () => {
    expect((await internalCall(env, 'GET', '/internal/stats/players')).json).toEqual({ players: 0 });
    const a = await mkUser(env, 51); const b = await mkUser(env, 52); await mkUser(env, 53);
    await mkTree(env, a); await mkTree(env, b);
    expect((await internalCall(env, 'GET', '/internal/stats/players')).json).toEqual({ players: 2 });
    await env.admin`update core.trees set deleted_at = now() where owner_id = 52`;
    expect((await internalCall(env, 'GET', '/internal/stats/players')).json).toEqual({ players: 1 });
    // the load test's synthetic people never count: this number is shown to the public
    await mkTree(env, await mkUser(env, LOAD_TEST_MIN_USER_ID)); await mkTree(env, await mkUser(env, LOAD_TEST_MIN_USER_ID + 200_000));
    expect((await internalCall(env, 'GET', '/internal/stats/players')).json).toEqual({ players: 1 });
    expect(await playersReader(env.admin, () => 0)()).toBe(1);
  });
  it('the players route is signed like every internal call: no signature -> 401', async () => {
    expect((await call(env, 'GET', '/internal/stats/players')).status).toBe(401);
  });
});
