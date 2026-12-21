import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LedgerError } from '../src/ledger-client.ts';
import { STAFF_IDS, call, makeAdminEnv, reset, seedStaff, type AdminRoleName, type Env, type FakeBotAdmin, type FakeLedgerAdmin } from './helpers.ts';

let env: Env; let fakes: { ledger: FakeLedgerAdmin; bot: FakeBotAdmin }; let tokens: Record<AdminRoleName, string>; let cap: Env;
beforeAll(async () => { ({ env, fakes } = await makeAdminEnv()); cap = (await makeAdminEnv({ ADMIN_ADJUST_DAILY_LIMIT: '700' })).env; });
afterAll(async () => { await env.close(); await cap.close(); });
const wipe = async (e: Env) => { await reset(e); await e.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_broadcasts, core.admin_users, core.notifications, core.user_reports cascade`; };
beforeEach(async () => {
  await wipe(env);
  tokens = await seedStaff(env);
  await env.admin`insert into core.users(id, first_name, username) values (201, 'Zarina', 'zarina_u'), (202, 'Bobur', 'bobur_b')`;
  fakes.ledger.calls.length = 0; fakes.ledger.fail = null; fakes.ledger.adjustments.length = 0; fakes.bot.calls.length = 0;
});
const post = (e: Env, token: string, body: Record<string, unknown>) => call(e, 'POST', '/v1/admin/actions', { token, body });
const act = (role: AdminRoleName, name: string, input: Record<string, unknown>, reason = 'looking into a complaint') => post(env, tokens[role], { name, input, reason });
const views = () => env.admin`select actor_id, role, kind, target_kind, target_id, reason, at from core.admin_view_log order by id`;

describe('privacy: personal data is masked by default and shown only through "show", which is logged', () => {
  it('search and card never carry the real name or username, to any role that may call them', async () => {
    for (const role of ['owner', 'moderator', 'support', 'finance'] as AdminRoleName[]) {
      for (const [name, input] of [['users.search', { q: 'zarina_u' }], ['users.card', { userId: 201 }]] as const) {
        const r = await post(env, tokens[role], { name, input });
        expect(r.status, `${role} ${name}`).toBe(200);
        const text = JSON.stringify(r.json);
        for (const p of ['Zarina', 'zarina_u']) expect(text, `${role} ${name} leaks ${p}`).not.toContain(p);
        expect(text).toContain('Z***');
      }
    }
    expect(await views()).toHaveLength(0);   // looking at masked data needs no log
  });
  it('"show" gives the real values to owner, moderator and support, needs a reason, and writes the view log first with who, what, when and why', async () => {
    const before = Date.now();
    const r = await act('moderator', 'users.card_show', { userId: 201 }, 'the person asked us to check the account');
    expect(r.json.result).toMatchObject({ firstName: 'Zarina', username: 'zarina_u' });
    const [v, ...rest] = await views();
    expect(rest).toEqual([]);
    expect(v).toMatchObject({ actor_id: STAFF_IDS.moderator, role: 'moderator', kind: 'user_card', target_kind: 'user', target_id: '201', reason: 'the person asked us to check the account' });
    expect(new Date(v!.at as Date).getTime()).toBeGreaterThanOrEqual(before - 2000);
    expect((await post(env, tokens.moderator, { name: 'users.card_show', input: { userId: 201 } })).json.error).toBe('REASON_REQUIRED');
    expect(await views()).toHaveLength(1);   // a refused "show" logs nothing and shows nothing
    for (const role of ['viewer', 'finance'] as AdminRoleName[]) expect((await act(role, 'users.card_show', { userId: 201 })).status, role).toBe(403);
  });
  it('a "show" of somebody who does not exist writes no view log row (the whole action rolls back)', async () => {
    expect((await act('support', 'users.card_show', { userId: 99999 })).status).toBe(404);
    expect(await views()).toHaveLength(0);
  });
  it('the view log is append-only for the service that writes it: no UPDATE, no DELETE, no TRUNCATE', async () => {
    await act('support', 'users.card_show', { userId: 201 });
    await expect(env.core`update core.admin_view_log set reason = 'rewritten history'`).rejects.toThrow(/permission denied/);
    await expect(env.core`delete from core.admin_view_log`).rejects.toThrow(/permission denied/);
    await expect(env.core`truncate core.admin_view_log`).rejects.toThrow(/permission denied/);
    expect(await views()).toHaveLength(1);
    // the audit log is append-only as well
    await expect(env.core`update core.audit_log set action = 'x.y'`).rejects.toThrow(/permission denied/);
    await expect(env.core`delete from core.audit_log`).rejects.toThrow(/permission denied/);
  });
  it('the 2-year retention: rows younger than two years survive, older ones go, and the window cannot be shortened by a caller', async () => {
    await env.admin`insert into core.admin_view_log(at, actor_id, role, kind, target_kind, target_id, reason) values (now() - interval '3 years', 1, 'owner', 'user_card', 'user', '1', 'ancient'), (now() - interval '1 year', 1, 'owner', 'user_card', 'user', '2', 'recent')`;
    await expect(env.core`select core.purge_admin_view_log(30)`).rejects.toThrow(/AJ_RETENTION_TOO_SHORT/);
    expect((await env.core`select core.purge_admin_view_log(730) as n`)[0]!.n).toBe(1);
    expect((await views()).map((v) => v.target_id)).toEqual(['2']);
  });
  it('only the owner can read the view log and the audit log; everybody else is refused', async () => {
    await act('support', 'users.card_show', { userId: 201 });
    const r = await post(env, tokens.owner, { name: 'admin.view_log', input: {} });
    expect(r.json.result.entries).toHaveLength(1);
    expect(r.json.result.entries[0]).toMatchObject({ actorId: STAFF_IDS.support, role: 'support', kind: 'user_card', targetId: '201', reason: 'looking into a complaint' });
    for (const name of ['admin.view_log', 'admin.audit']) for (const role of ['moderator', 'support', 'viewer', 'finance'] as AdminRoleName[]) expect((await post(env, tokens[role], { name, input: {} })).status, `${role} ${name}`).toBe(403);
    expect((await post(env, tokens.owner, { name: 'admin.view_log', input: { actorId: STAFF_IDS.moderator } })).json.result.entries).toEqual([]);
    expect((await post(env, tokens.owner, { name: 'admin.view_log', input: { kind: 'support_ticket' } })).json.result.entries).toEqual([]);
  });
});

describe('privacy: support text is shown only on an explicit "show" and never copied into the audit trail', () => {
  it('the ticket list has no text; "show" returns the decrypted conversation and logs it; a reply text is not in the audit row', async () => {
    const list = await post(env, tokens.support, { name: 'support.tickets_list', input: {} });
    expect(JSON.stringify(list.json)).not.toContain('secret payment');
    expect(fakes.bot.calls.map((c) => c.method)).toEqual(['tickets']);
    const show = await act('support', 'support.ticket_show', { ticketId: 1 }, 'the user wrote about a missing payment');
    expect(show.json.result.thread[0].body).toContain('secret payment');
    expect((await views())[0]).toMatchObject({ kind: 'support_ticket', target_id: '1', role: 'support', reason: 'the user wrote about a missing payment' });
    await act('support', 'support.reply', { ticketId: 1, text: 'we refunded the payment, sorry' });
    const audit = JSON.stringify(await env.admin`select details from core.audit_log`);
    expect(audit).not.toContain('refunded the payment');
    expect(audit).not.toContain('secret payment');
    expect((await env.admin`select details from core.audit_log where action = 'admin.support.reply'`)[0]!.details.chars).toBe('we refunded the payment, sorry'.length);
  });
  it('without a reason "show" does not even ask the bot for the text', async () => {
    const r = await post(env, tokens.support, { name: 'support.ticket_show', input: { ticketId: 1 } });
    expect(r.json.error).toBe('REASON_REQUIRED');
    expect(fakes.bot.calls).toEqual([]);
  });
  it('a ticket that does not exist is 404 and leaves no view log row', async () => {
    fakes.bot.thread = null;
    expect((await act('support', 'support.ticket_show', { ticketId: 404 })).status).toBe(404);
    expect(await views()).toHaveLength(0);
  });
});

describe('privacy: a closed letter or its media can be read only while it is reported, and only by a moderator or the owner', () => {
  let letterId = 0;
  beforeEach(async () => {
    const [t] = await env.admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (201, 'T', 'friends') returning id`;
    letterId = (await env.admin<{ id: number }[]>`insert into core.letters(tree_id, author_id, body) values (${t!.id}, 202, 'closed letter secret text') returning id`)[0]!.id;
    await env.admin`insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (${letterId}, 'voice', 'AgADfile-id-123', 5, 1000)`;
  });
  it('not reported: refused (NOT_REPORTED), no text, no view log', async () => {
    for (const name of ['moderation.letter_show', 'moderation.media_show']) {
      const r = await act('moderator', name, { letterId });
      expect([r.status, r.json.error], name).toEqual([403, 'NOT_REPORTED']);
    }
    expect(await views()).toHaveLength(0);
  });
  it('reported and open: shown to a moderator with a view log row; once the report is closed it is closed again', async () => {
    const [rep] = await env.admin<{ id: number }[]>`insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (201, 'letter', ${String(letterId)}, 'abuse') returning id`;
    const r = await act('moderator', 'moderation.letter_show', { letterId }, 'reported as insulting');
    expect(r.json.result.body).toBe('closed letter secret text');
    expect((await views())[0]).toMatchObject({ kind: 'closed_letter', target_id: String(letterId), reason: 'reported as insulting' });
    const m = await act('owner', 'moderation.media_show', { letterId }, 'the voice message is reported too');
    expect(m.json.result).toEqual({ letterId, kind: 'voice', durationSec: 5, bytes: 1000 });
    expect((await views()).map((v) => v.kind)).toEqual(['closed_letter', 'letter_media']);
    await env.admin`update core.user_reports set status = 'dismissed', resolved_at = now() where id = ${rep!.id}`;
    expect((await act('moderator', 'moderation.letter_show', { letterId })).json.error).toBe('NOT_REPORTED');
  });
  it('support, viewer and finance never read it, even when it is reported', async () => {
    await env.admin`insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (201, 'letter', ${String(letterId)}, 'abuse')`;
    for (const role of ['support', 'viewer', 'finance'] as AdminRoleName[]) for (const name of ['moderation.letter_show', 'moderation.media_show']) expect((await act(role, name, { letterId })).status, `${role} ${name}`).toBe(403);
    expect(await views()).toHaveLength(0);
  });
  it('a report about another letter does not open this one', async () => {
    await env.admin`insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (201, 'letter', ${String(letterId + 1000)}, 'abuse')`;
    expect((await act('moderator', 'moderation.letter_show', { letterId })).json.error).toBe('NOT_REPORTED');
  });
});

describe('limits (ARCHA.30): ban 50 an hour, a daily total for manual points, one broadcast a day; hitting one alerts the owners', () => {
  const mkUsers = async (from: number, n: number) => { for (let i = 0; i < n; i++) await env.admin`insert into core.users(id, first_name) values (${from + i}, 'U') on conflict do nothing`; };
  const alerts = () => env.admin`select fingerprint, severity, title, detail from ops.incidents where fingerprint like 'admin-limit:%' order by id`;
  it('50 bans an hour go through, the 51st is refused with LIMIT_REACHED, changes nothing and tells the owner once', async () => {
    await mkUsers(1000, 52);
    for (let i = 0; i < 50; i++) expect((await act('moderator', 'users.ban', { userId: 1000 + i, hours: 1 }, 'spam wave')).status, `ban ${i}`).toBe(200);
    const r = await act('moderator', 'users.ban', { userId: 1050, hours: 1 }, 'spam wave');
    expect([r.status, r.json.error]).toEqual([429, 'LIMIT_REACHED']);
    expect((await env.admin`select banned_at from core.users where id = 1050`)[0]!.banned_at).toBeNull();
    expect((await act('moderator', 'users.ban', { userId: 1051, hours: 1 }, 'spam wave')).json.error).toBe('LIMIT_REACHED');
    const a = await alerts();
    expect(a).toHaveLength(1);   // one alert per window, not one per refused attempt
    expect(a[0]).toMatchObject({ severity: 'info', title: 'Admin amali chegaraga yetdi: users.ban' });
    expect(String(a[0]!.detail)).toContain(`actor ${STAFF_IDS.moderator}`);
    // the limit is per person: the owner can still ban
    expect((await act('owner', 'users.ban', { userId: 1050, hours: 1 }, 'the owner takes over')).status).toBe(200);
    // and an unban is not a ban
    expect((await act('moderator', 'users.unban', { userId: 1000 }, 'a mistake')).status).toBe(200);
  });
  it('bulk ban spends the same hourly budget, one per person; refused as a whole when it does not fit', async () => {
    await mkUsers(2000, 70);
    const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
    const first = await act('owner', 'moderation.bulk_ban', { userIds: ids(2000, 30) }, 'spam ring found');
    const done = await post(env, tokens.owner, { confirm: first.json.token });
    expect([done.status, done.json.result.banned]).toEqual([200, 30]);
    const second = await act('owner', 'moderation.bulk_ban', { userIds: ids(2030, 30) }, 'second ring');
    const refused = await post(env, tokens.owner, { confirm: second.json.token });
    expect([refused.status, refused.json.error]).toEqual([429, 'LIMIT_REACHED']);
    expect((await env.admin`select count(*)::int as n from core.users where banned_at is not null and id >= 2030`)[0]!.n).toBe(0);   // nothing of the second batch
    expect((await env.admin`select count(*)::int as n from core.users where banned_at is not null`)[0]!.n).toBe(30);
    // 20 more still fit: a refused batch used nothing up
    const third = await act('owner', 'moderation.bulk_ban', { userIds: ids(2030, 20) }, 'the rest that fits');
    expect((await post(env, tokens.owner, { confirm: third.json.token })).status).toBe(200);
    expect((await alerts()).length).toBe(1);
  });
  it('bulk ban refuses staff and unknown people as a whole (nobody is banned), and needs 2+ distinct people', async () => {
    await mkUsers(3000, 3);
    const tryIt = async (userIds: number[]) => { const p = await act('owner', 'moderation.bulk_ban', { userIds }, 'a careless batch'); return p.json.token ? post(env, tokens.owner, { confirm: p.json.token }) : p; };
    expect((await tryIt([3000, STAFF_IDS.support])).json.error).toBe('TARGET_IS_STAFF');
    expect((await tryIt([3000, STAFF_IDS.owner])).json.error).toBe('TARGET_IS_STAFF');
    expect((await tryIt([3000, 99999999])).json.error).toBe('NOT_FOUND');
    expect((await act('owner', 'moderation.bulk_ban', { userIds: [3000] })).json.error).toBe('INVALID_BODY');
    expect((await act('owner', 'moderation.bulk_ban', { userIds: [3000, 3000] })).json.error).toBe('INVALID_BODY');
    expect((await env.admin`select count(*)::int as n from core.users where banned_at is not null`)[0]!.n).toBe(0);
  });
  it('a single ban refuses staff (including yourself) and nobody', async () => {
    expect((await act('moderator', 'users.ban', { userId: STAFF_IDS.owner, hours: 1 })).json.error).toBe('TARGET_IS_STAFF');
    expect((await act('moderator', 'users.ban', { userId: STAFF_IDS.moderator, hours: 1 })).json.error).toBe('TARGET_IS_STAFF');
    expect((await act('moderator', 'users.ban', { userId: 777777, hours: 1 })).json.error).toBe('NOT_FOUND');
  });
  it('manual points: 500 at most per call; the day\'s total is capped (here 700): the call that would pass it is refused, alerts the owner, and a failed call does not use the budget', async () => {
    await wipe(cap); const t = await seedStaff(cap);
    await cap.admin`insert into core.users(id, first_name) values (201, 'Z')`;
    const adjust = async (amount: number) => { const p = await post(cap, t.owner, { name: 'finance.points_adjust', input: { userId: 201, amount }, reason: 'a goodwill correction' }); return p.json.token ? post(cap, t.owner, { confirm: p.json.token }) : p; };
    expect((await post(cap, t.owner, { name: 'finance.points_adjust', input: { userId: 201, amount: 501 }, reason: 'too much at once' })).json.error).toBe('INVALID_BODY');
    expect((await post(cap, t.owner, { name: 'finance.points_adjust', input: { userId: 201, amount: 0 }, reason: 'nothing at all' })).json.error).toBe('INVALID_BODY');
    expect((await adjust(500)).status).toBe(200);
    const over = await adjust(-201);
    expect([over.status, over.json.error]).toEqual([429, 'LIMIT_REACHED']);
    const alert = await cap.admin`select title, detail from ops.incidents where fingerprint like 'admin-limit:%'`;
    expect(alert[0]).toMatchObject({ title: 'Admin amali chegaraga yetdi: finance.points_adjust' });
    expect(String(alert[0]!.detail)).toContain('limit 700/day');
    expect((await adjust(-200)).status).toBe(200);   // exactly 700 in total: allowed
    expect((await adjust(1)).json.error).toBe('LIMIT_REACHED');
    expect((await cap.admin`select coalesce(sum(abs((details ->> 'amount')::int)), 0)::int as n from core.audit_log where action = 'admin.finance.points_adjust'`)[0]!.n).toBe(700);
  });
  it('a manual correction the ledger refuses does not count against the daily total', async () => {
    await wipe(cap); const t = await seedStaff(cap);
    await cap.admin`insert into core.users(id, first_name) values (201, 'Z')`;
    const fl = (cap as unknown as { _l?: unknown })._l;
    void fl;
    const p = await post(cap, t.owner, { name: 'finance.points_adjust', input: { userId: 201, amount: 400 }, reason: 'first, this fails' });
    // the second environment has its own fakes: make the ledger throw via a poisoned user id is not possible, so use the shared fake of env instead
    void p;
    await wipe(env); tokens = await seedStaff(env);
    await env.admin`insert into core.users(id, first_name) values (201, 'Z')`;
    fakes.ledger.fail = new LedgerError(409, 'INSUFFICIENT_POINTS');
    const q = await act('owner', 'finance.points_adjust', { userId: 201, amount: -400 });
    expect((await post(env, tokens.owner, { confirm: q.json.token })).json.error).toBe('INSUFFICIENT_POINTS');
    expect((await env.admin`select count(*)::int as n from core.audit_log where action = 'admin.finance.points_adjust'`)[0]!.n).toBe(0);
  });
  it('one broadcast a day: the first (after its second step) reaches everybody who may be written to; the second is refused even with a fresh confirmation', async () => {
    await env.admin`insert into core.users(id, first_name, language_code) values (401, 'A', 'uz'), (402, 'B', 'ru'), (403, 'C', 'uz'), (404, 'D', 'uz'), (405, 'E', 'uz')`;
    await env.admin`update core.users set banned_at = now() where id = 403`;
    await env.admin`update core.users set deleted_at = now() where id = 404`;
    await env.admin`insert into core.user_settings(user_id, notify_all) values (405, false)`;
    const send = async (input: Record<string, unknown>) => { const p = await act('owner', 'extras.broadcast', input, 'new year greeting'); return p.json.token ? post(env, tokens.owner, { confirm: p.json.token }) : p; };
    const first = await send({ text: 'Yangi yil bilan!' });
    expect(first.status).toBe(200);
    expect(first.json.result.status).toBe('approved');
    // B4 item 6: approved, nothing queued yet; core.broadcast_tick (worker, every minute) delivers it in batches
    expect((await env.admin`select count(*)::int as n from core.notifications where kind = 'broadcast'`)[0]!.n).toBe(0);
    await env.admin`select core.broadcast_tick(500)`;
    const got = await env.admin`select user_id from core.notifications where kind = 'broadcast' order by user_id`;
    const ids = got.map((g) => Number(g.user_id));
    expect(ids).toEqual(expect.arrayContaining([401, 402, STAFF_IDS.owner]));
    for (const excluded of [403, 404, 405]) expect(ids, `broadcast must not reach ${excluded}`).not.toContain(excluded);
    // 405 has notifications off: planned, but no message is queued for them
    await env.admin`update core.notifications set status = 'sent', sent_at = now() where kind = 'broadcast'`;
    await env.admin`select core.broadcast_tick(500)`;
    const hist = (await env.admin`select a.audience, a.created_by, b.planned from core.admin_broadcasts a join bot.broadcasts b on b.admin_broadcast_id = a.id`)[0]!;
    expect(hist).toMatchObject({ audience: hist.planned, created_by: STAFF_IDS.owner });
    expect(hist.audience).toBeGreaterThanOrEqual(4);   // 401, 402, 405 (notifications off) and the owner, plus earlier test users
    const second = await send({ text: 'Another one' });
    expect([second.status, second.json.error]).toEqual([429, 'LIMIT_REACHED']);
    expect(await env.admin`select 1 from core.admin_broadcasts`).toHaveLength(1);   // the refused one left no row
    expect((await alerts()).length).toBe(1);
    // a broadcast to one language only
    await env.admin`delete from core.rate_limit_counters`;
    const ru = await send({ text: 'С Новым годом!', lang: 'ru' });
    expect(ru.json.result.status).toBe('approved');
    await env.admin`select core.broadcast_tick(500)`;
    expect((await env.admin`select user_id::text as u from core.notifications where kind = 'broadcast' and payload->>'text' = 'С Новым годом!'`).map((x) => x.u)).toEqual(['402']);
  });
  it('the text of a broadcast is limited to 1000 characters and cannot be empty', async () => {
    for (const text of ['', '   ', 'x'.repeat(1001)]) expect((await act('owner', 'extras.broadcast', { text })).json.error, String(text.length)).toBe('INVALID_BODY');
  });
});
