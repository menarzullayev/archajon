// Marketing source tracking: the bot's /internal/users/:id/source, the `src` prop of tree_created, and the admin report marketing.sources_report.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { funnelHash } from '../src/funnel.ts';
import { call, login, makeAdminEnv, mkTree, reset, seedQuestions, seedStaff, type AdminRoleName, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

const PEPPER = 'funnel-pepper-0123456789-0123456789-abcdef';
let env: Env; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env } = await makeAdminEnv({ ANON_PEPPER: PEPPER })); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_users, analytics.events cascade`;
  tokens = await seedStaff(env);
  await seedQuestions(env, 30);
});

const source = (id: number, body: unknown) => internalCall(env, 'POST', `/internal/users/${id}/source`, body);
const report = (role: AdminRoleName, input: unknown) => call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body: { name: 'marketing.sources_report', input } });
const today = () => new Date().toISOString().slice(0, 10);
const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('POST /internal/users/:id/source', () => {
  it('stores the code of a person who has no account yet, once: the first start wins', async () => {
    expect((await source(7001, { src: 'ig' })).json).toEqual({ recorded: true });
    expect((await source(7001, { src: 'yt_anna' })).json).toEqual({ recorded: false });
    expect(await env.admin`select user_id::int as id, source from core.user_sources where user_id = 7001`).toEqual([{ id: 7001, source: 'ig' }]);
    expect((await env.admin`select count(*)::int as n from core.users where id = 7001`)[0]!.n).toBe(0);   // no account is created
  });
  it.each([{ src: 'IG' }, { src: '' }, { src: 'a-b' }, { src: 'x'.repeat(33) }, { src: 7 }, {}, { src: 'ok', name: 'Ali' }, { src: 'tg ' }])('refuses %j and stores nothing', async (body) => {
    expect((await source(7002, body)).status).toBe(400);
    expect(await env.admin`select 1 from core.user_sources`).toHaveLength(0);
  });
  it('a bad id is 400, a missing or wrong signature is 401', async () => {
    expect((await internalCall(env, 'POST', '/internal/users/0/source', { src: 'tg' })).status).toBe(400);
    expect((await internalCall(env, 'POST', '/internal/users/abc/source', { src: 'tg' })).status).toBe(400);
    expect((await call(env, 'POST', '/internal/users/7003/source', { body: { src: 'tg' } })).status).toBe(401);
    expect((await internalCall(env, 'POST', '/internal/users/7003/source', { src: 'tg' }, { key: 'wrong-key-wrong-key' })).status).toBe(401);
    expect(await env.admin`select 1 from core.user_sources`).toHaveLength(0);
  });
  it('32 characters of [a-z0-9_] are accepted', async () => {
    expect((await source(7004, { src: 'a0_'.repeat(10) + 'ab' })).json).toEqual({ recorded: true });
  });
});

describe('the tree_created event carries the source', () => {
  const treeEvents = () => env.admin<{ user_hash: string; props: unknown }[]>`select user_hash, props from analytics.events where name = 'tree_created.v1'`;
  it('src is the person\'s stored code, and no other prop is added', async () => {
    await source(7010, { src: 'tt' });
    const r = await login(env, { id: 7010, first_name: 'Ali', language_code: 'uz' });
    await mkTree(env, r.token);
    expect(await treeEvents()).toEqual([{ user_hash: funnelHash(PEPPER, 7010), props: { src: 'tt' } }]);
  });
  it('a person without a source writes the event exactly as before', async () => {
    const r = await login(env, { id: 7011, first_name: 'Vali', language_code: 'uz' });
    await mkTree(env, r.token);
    expect(await treeEvents()).toEqual([{ user_hash: funnelHash(PEPPER, 7011), props: {} }]);
  });
  it('the bot\'s start_pressed event may carry src; a malformed src is refused', async () => {
    expect((await internalCall(env, 'POST', '/internal/funnel', { userId: 7012, name: 'start_pressed', props: { source: 'plain', src: 'fb' } })).json).toEqual({ tracked: true });
    expect((await internalCall(env, 'POST', '/internal/funnel', { userId: 7012, name: 'start_pressed', props: { source: 'plain', src: 'FB' } })).status).toBe(400);
    expect((await env.admin`select props from analytics.events where name = 'start_pressed.v1'`).map((r) => r.props)).toEqual([{ source: 'plain', src: 'fb' }]);
  });
});

describe('admin action marketing.sources_report', () => {
  it('groups starts, trees and purchases per source for the range, refunded purchases not counted', async () => {
    await env.admin`insert into core.users(id, first_name) values (7020, 'A'), (7021, 'B'), (7022, 'C')`;
    for (const [id, src] of [[7020, 'tg'], [7021, 'tg'], [7022, 'ref']] as const) await env.admin`select core.record_source(${id}, ${src})`;
    await env.admin`insert into core.trees(owner_id, title, topic) values (7020, 'T', 'friends')`;
    await env.admin`select core.record_source_purchase(7020, 'ch_1', 50), core.record_source_purchase(7021, 'ch_2', 20), core.record_source_purchase(7021, 'ch_3', 5)`;
    await env.admin`select core.refund_source_purchase('ch_3')`;
    const r = await report('finance', { from: shift(-1), to: shift(1) });
    expect([r.status, r.json.result]).toEqual([200, { from: shift(-1), to: shift(1), sources: [
      { source: 'tg', starts: 2, trees: 1, purchases: 2, stars: 70 },
      { source: 'ref', starts: 1, trees: 0, purchases: 0, stars: 0 },
    ] }]);
    expect((await report('owner', { from: shift(5), to: shift(6) })).json.result.sources).toEqual([]);   // nothing in that range
  });
  it('a day is a Tashkent day with both ends inclusive: from = to = today sees a start made now; a deleted tree is not counted', async () => {
    const tk = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
    await env.admin`insert into core.users(id, first_name) values (7030, 'A')`;
    await env.admin`select core.record_source(7030, 'fb')`;
    await env.admin`insert into core.trees(owner_id, title, topic, deleted_at) values (7030, 'T', 'friends', now())`;
    expect((await report('owner', { from: tk, to: tk })).json.result.sources).toEqual([{ source: 'fb', starts: 1, trees: 0, purchases: 0, stars: 0 }]);
  });
  it('deleting the account removes the source and its purchases (nothing else of the person is kept here)', async () => {
    await env.admin`insert into core.users(id, first_name) values (7031, 'A'), (7032, 'B')`;
    await env.admin`select core.record_source(7031, 'tg'), core.record_source(7032, 'tg')`;
    await env.admin`select core.record_source_purchase(7031, 'ch_x', 10), core.record_source_purchase(7032, 'ch_y', 10)`;
    await env.admin`update core.users set deleted_at = now() where id = 7031`;
    expect(await env.admin`select user_id::text from core.user_sources`).toEqual([{ user_id: '7032' }]);
    expect(await env.admin`select charge_id from core.source_purchases`).toEqual([{ charge_id: 'ch_y' }]);
  });
  it('is audited like every admin action', async () => {
    await report('viewer', { from: today(), to: today() });
    expect(await env.admin`select action from core.audit_log where action = 'admin.marketing.sources_report'`).toHaveLength(1);
  });
  it('moderator and support may not read it; the others may', async () => {
    for (const role of ['moderator', 'support'] as const) expect((await report(role, { from: today(), to: today() })).status, role).toBe(403);
    for (const role of ['owner', 'viewer', 'finance'] as const) expect((await report(role, { from: today(), to: today() })).status, role).toBe(200);
  });
  it.each([
    ['a date that does not exist', { from: '2026-02-30', to: '2026-03-01' }],
    ['a wrong shape', { from: '2026-12-1', to: '2026-12-15' }],
    ['from after to', { from: '2026-12-15', to: '2026-12-14' }],
    ['a range of 367 days', { from: '2025-01-01', to: '2026-01-03' }],
    ['a missing end', { from: '2026-12-01' }],
    ['an extra field', { from: '2026-12-01', to: '2026-12-02', source: 'tg' }],
  ])('refuses %s', async (_n, input) => {
    expect((await report('owner', input)).status).toBe(400);
  });
  it('a range of exactly 366 days is allowed', async () => {
    expect((await report('owner', { from: '2025-12-15', to: '2026-12-15' })).status).toBe(200);
  });
});
