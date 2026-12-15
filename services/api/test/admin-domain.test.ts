import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PRICES_VERSION } from '@archajon/shared';
import { STAFF_IDS, call, makeAdminEnv, mkUser, reset, seedQuestions, seedStaff, type AdminRoleName, type Env, type FakeBotAdmin, type FakeLedgerAdmin } from './helpers.ts';

let env: Env; let fakes: { ledger: FakeLedgerAdmin; bot: FakeBotAdmin }; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env, fakes } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_broadcasts, core.admin_users, core.notifications, core.content_reports, core.legal_documents cascade`;
  tokens = await seedStaff(env);
  await seedQuestions(env, 12);
  await env.admin`insert into core.users(id, first_name, username) values (201, 'Target', 'target_t'), (202, 'Other', null)`;
  await env.admin`insert into core.feature_flags(key, enabled) values ('guest_mode', false) on conflict do nothing`;
  await env.admin`insert into core.app_config(key, value) values ('ui.maintenance', 'false') on conflict do nothing`;
  fakes.ledger.calls.length = 0; fakes.ledger.refunds = []; fakes.ledger.flags = []; fakes.ledger.fail = null;
});
const post = (role: AdminRoleName, body: Record<string, unknown>) => call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body });
/** run a low/medium action, or prepare + confirm a high one */
async function run(role: AdminRoleName, name: string, input: Record<string, unknown>, reason = 'a reason for the test') {
  const first = await post(role, { name, input, reason });
  return first.json?.status === 'pending' ? post(role, { confirm: first.json.token }) : first;
}

describe('users', () => {
  it('a timed ban expires on its own date, a permanent one has none; the banned person is refused by the API until unbanned', async () => {
    const tok = await mkUser(env, 301, 'Soon banned');
    expect((await run('moderator', 'users.ban', { userId: 301, hours: 2 })).status).toBe(200);
    const [b] = await env.admin`select expires_at, by_user_id, reason from core.user_bans where user_id = 301`;
    expect(new Date(b!.expires_at as Date).getTime() - Date.now()).toBeGreaterThan(110 * 60_000);
    expect(new Date(b!.expires_at as Date).getTime() - Date.now()).toBeLessThan(121 * 60_000);
    expect(b).toMatchObject({ by_user_id: STAFF_IDS.moderator, reason: 'a reason for the test' });
    expect((await call(env, 'GET', '/v1/me', { token: tok })).json.error).toBe('BANNED');
    await run('moderator', 'users.ban', { userId: 302, hours: null }).catch(() => null);
    await mkUser(env, 302, 'Forever');
    expect((await run('moderator', 'users.ban', { userId: 302 })).status).toBe(200);
    expect((await env.admin`select expires_at from core.user_bans where user_id = 302`)[0]!.expires_at).toBeNull();
    expect((await run('moderator', 'users.unban', { userId: 301 })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: tok })).status).toBe(200);
  });
  it('search finds by id and by username (with or without @, any case), not by a part of a name; unknown is an empty list; the card of an unknown person is 404', async () => {
    for (const q of ['201', '@target_t', 'TARGET_T', 'target_t']) expect((await run('support', 'users.search', { q })).json.result.users.map((u: any) => u.id), q).toEqual([201]);
    for (const q of ['targ', 'Target', '999999', "x'; drop table core.users;--"]) expect((await run('support', 'users.search', { q })).json.result.users, q).toEqual([]);
    expect((await run('support', 'users.card', { userId: 9999999 })).status).toBe(404);
    expect((await run('support', 'users.search', { q: '' })).json.error).toBe('INVALID_BODY');
  });
  it('requests list only the live ones; force deletion without a request is 404; force export does not stack', async () => {
    expect((await run('owner', 'users.force_deletion', { userId: 201 })).json.error).toBe('NOT_FOUND');
    await env.admin`select core.request_deletion(202)`;
    const r = (await run('support', 'users.requests', {})).json.result;
    expect(r.deletions.map((d: any) => d.userId)).toEqual([202]);
    const a = (await run('support', 'users.force_export', { userId: 201 })).json.result;
    const b = (await run('support', 'users.force_export', { userId: 201 })).json.result;
    expect([a.duplicate, b.duplicate, a.id === b.id]).toEqual([false, true, true]);
    expect((await run('support', 'users.force_export', { userId: 9999999 })).status).toBe(404);
  });
  it('revoking sessions of an unknown person is 404', async () => {
    expect((await run('support', 'users.revoke_sessions', { userId: 9999999 })).status).toBe(404);
  });
});

describe('finance', () => {
  it('a refund approval changes nothing until the second step; the ledger gets the approver\'s id and the audit row says the same', async () => {
    const p = await post('finance', { name: 'finance.refund_approve', input: { id: 4 }, reason: 'the points are unspent' });
    expect(p.json.status).toBe('pending');
    expect(fakes.ledger.calls.filter((c) => c.method === 'decideRefund')).toHaveLength(0);
    await post('finance', { confirm: p.json.token });
    expect(fakes.ledger.calls.filter((c) => c.method === 'decideRefund')).toEqual([{ method: 'decideRefund', args: [4, STAFF_IDS.finance, 'approve'] }]);
    expect((await env.admin`select actor_id, target_kind, target_id from core.audit_log where action = 'admin.finance.refund_approve'`)[0]).toMatchObject({ actor_id: STAFF_IDS.finance, target_kind: 'refund_request', target_id: '4' });
  });
  it('a rejection is medium: one call with a reason', async () => {
    expect((await post('finance', { name: 'finance.refund_reject', input: { id: 4 }, reason: 'the points were spent' })).json.status).toBe('done');
  });
  it('report ranges must be real dates and from <= to; the status of lists is limited to the known ones', async () => {
    for (const input of [{ from: '2026-12-15', to: '2026-12-01' }, { from: '2026/12/01', to: '2026-12-02' }, { from: '2026-12-01' }]) expect((await post('finance', { name: 'finance.report_revenue', input })).json.error, JSON.stringify(input)).toBe('INVALID_BODY');
    expect((await post('finance', { name: 'finance.refunds_list', input: { status: 'weird' } })).json.error).toBe('INVALID_BODY');
    expect((await post('finance', { name: 'finance.flags_list', input: { status: 'confirmed' } })).status).toBe(200);
  });
  it('the ledger decides whether a refund is possible: its 404/409 answers pass through with their own code', async () => {
    const { LedgerError } = await import('../src/ledger-client.ts');
    fakes.ledger.fail = new LedgerError(404, 'REQUEST_NOT_FOUND');
    const r = await post('finance', { name: 'finance.refund_reject', input: { id: 999 }, reason: 'there is no such request' });
    expect([r.status, r.json.error]).toEqual([404, 'REQUEST_NOT_FOUND']);
  });
});

describe('content', () => {
  it('a hidden question is no longer offered to players, a restored one is again; unknown ids are 404', async () => {
    const t = await mkUser(env, 401, 'Player');
    const offered = async () => (await call(env, 'GET', '/v1/questions?limit=50', { token: t })).json.questions.map((q: any) => q.id) as number[];
    const first = (await offered())[0]!;
    expect((await run('moderator', 'content.question_hide', { id: first })).status).toBe(200);
    expect(await offered()).not.toContain(first);
    expect((await run('moderator', 'content.question_restore', { id: first })).status).toBe(200);
    expect(await offered()).toContain(first);
    expect((await run('moderator', 'content.question_hide', { id: 9999999 })).status).toBe(404);
  });
  it('a closed content report is final; open ones move new -> reviewed -> fixed; an unknown one is 404', async () => {
    const qid = (await env.admin<{ id: number }[]>`select id from core.questions limit 1`)[0]!.id;
    const [r] = await env.admin<{ id: number }[]>`select (core.file_content_report(201, 'question', ${qid}, null, 'uz', 'typo', null)).id as id`;
    expect((await run('moderator', 'content.report_status', { id: r!.id, status: 'reviewed' })).status).toBe(200);
    expect((await run('moderator', 'content.report_status', { id: r!.id, status: 'fixed' })).status).toBe(200);
    expect((await run('moderator', 'content.report_status', { id: r!.id, status: 'dismissed' })).json.error).toBe('NOT_FOUND');
    expect((await run('moderator', 'content.report_status', { id: 999999, status: 'fixed' })).json.error).toBe('NOT_FOUND');
    expect((await run('moderator', 'content.report_status', { id: r!.id, status: 'new' })).json.error).toBe('INVALID_BODY');
  });
  it('the blocklist: a rule works at once, adding it again re-activates it, switching it off stops it; a broken regex is refused', async () => {
    const blocked = async (text: string) => (await env.admin`select core.text_blocked(${text}, 'uz') as s`)[0]!.s as string | null;
    const id = (await run('moderator', 'content.blocklist_add', { pattern: 'forbiddenword', kind: 'word' })).json.result.id as number;
    expect(await blocked('this has forbiddenword in it')).toBe('block');
    expect((await run('moderator', 'content.blocklist_toggle', { id, active: false })).status).toBe(200);
    expect(await blocked('this has forbiddenword in it')).toBeNull();
    expect((await run('moderator', 'content.blocklist_add', { pattern: 'forbiddenword', kind: 'word' })).json.result.id).toBe(id);
    expect(await blocked('forbiddenword')).toBe('block');
    expect((await run('moderator', 'content.blocklist_add', { pattern: '([unclosed', kind: 'regex' })).json.error).toBe('INVALID_BODY');
    expect((await run('moderator', 'content.blocklist_add', { pattern: 'x'.repeat(201), kind: 'word' })).json.error).toBe('INVALID_BODY');
    expect((await run('moderator', 'content.blocklist_toggle', { id: 999999, active: true })).json.error).toBe('NOT_FOUND');
  });
  it('a new legal version retires the previous one of the same kind, language and jurisdiction only; the same version twice is refused', async () => {
    const publish = (version: string, o: Record<string, unknown> = {}) => run('owner', 'content.legal_publish', { kind: 'privacy', version, lang: 'uz', url: `https://example.test/privacy-${version}`, effectiveAt: new Date(Date.now() - 1000).toISOString(), ...o });
    await env.admin`insert into core.legal_documents(kind, version, lang, url, effective_at) values ('privacy', '1', 'uz', 'https://example.test/p1', now() - interval '30 days'), ('privacy', '1', 'ru', 'https://example.test/p1ru', now() - interval '30 days'), ('terms', '1', 'uz', 'https://example.test/t1', now() - interval '30 days')`;
    expect((await publish('2')).status).toBe(200);
    const rows = await env.admin`select kind, version, lang, retired_at is not null as retired from core.legal_documents order by kind, lang, version`;
    expect(rows.map((r) => `${r.kind}:${r.lang}:${r.version}:${r.retired}`)).toEqual(['privacy:ru:1:false', 'privacy:uz:1:true', 'privacy:uz:2:false', 'terms:uz:1:false']);
    expect((await publish('2')).json.error).toBe('ALREADY_EXISTS');
    expect((await publish('3', { url: 'http://insecure.test/x' })).json.error).toBe('INVALID_BODY');
  });
});

describe('moderation', () => {
  it('an appeal can be decided once; the history lists the actions of a person', async () => {
    await env.admin`select core.record_moderation(${STAFF_IDS.moderator}, 'warn', 'user', '201', 'a warning to appeal', null, null, null)`;
    await env.admin`select core.file_appeal(1, 201, 'I disagree with this warning')`;
    expect((await run('moderator', 'moderation.appeal_decide', { id: 1, accept: false })).status).toBe(200);
    expect((await run('moderator', 'moderation.appeal_decide', { id: 1, accept: true })).json.error).toBe('APPEAL_ALREADY_DECIDED');
    expect((await run('moderator', 'moderation.appeal_decide', { id: 999, accept: true })).json.error).toBe('APPEAL_NOT_FOUND');
    expect((await run('support', 'moderation.history', { userId: 201 })).json.result.actions.map((a: any) => a.kind)).toEqual(['warn']);
    expect((await run('support', 'moderation.history', { userId: 202 })).json.result.actions).toEqual([]);
  });
});

describe('system', () => {
  it('a feature flag changes with a reason; an unknown flag is 404 (flags come from migrations)', async () => {
    expect((await run('owner', 'system.flag_set', { key: 'guest_mode', enabled: true, rolloutPercent: 30 })).status).toBe(200);
    expect(await env.admin`select enabled, rollout_percent, updated_by from core.feature_flags where key = 'guest_mode'`).toMatchObject([{ enabled: true, rollout_percent: 30, updated_by: STAFF_IDS.owner }]);
    expect((await run('owner', 'system.flag_set', { key: 'no_such_flag', enabled: true })).json.error).toBe('NOT_FOUND');
    expect((await run('owner', 'system.flag_set', { key: 'Bad Key', enabled: true })).json.error).toBe('INVALID_BODY');
    expect((await run('owner', 'system.flag_set', { key: 'guest_mode', enabled: true, rolloutPercent: 101 })).json.error).toBe('INVALID_BODY');
  });
  it('only whitelisted config keys with the right shape can be set, and only after the second step; the history records who', async () => {
    const p = await post('owner', { name: 'system.config_set', input: { key: 'retention.outbox_days', value: 45 }, reason: 'keep the outbox a bit longer' });
    expect(p.json.status).toBe('pending');
    expect((await env.admin`select 1 from core.app_config where key = 'retention.outbox_days'`)).toHaveLength(0);
    expect((await post('owner', { confirm: p.json.token })).status).toBe(200);
    expect((await env.admin`select value, updated_by from core.app_config where key = 'retention.outbox_days'`)[0]).toMatchObject({ value: 45, updated_by: STAFF_IDS.owner });
    for (const [key, value] of [['retention.outbox_days', 3], ['retention.outbox_days', '45'], ['retention.analytics_events_days', 9999], ['ui.maintenance', 'yes'], ['support.hours', { tz: 'x' }]] as const) {
      expect((await run('owner', 'system.config_set', { key, value })).json.error, `${key}=${JSON.stringify(value)}`).toBe('INVALID_BODY');
    }
    for (const key of ['bot.token', 'session.secret', 'retention.nonsense', 'ledger.prices', '']) expect((await run('owner', 'system.config_set', { key, value: 1 })).json.error, key).toBe('INVALID_BODY');
    expect((await env.admin`select count(*)::int as n from core.app_config where key not in ('ui.maintenance', 'support.hours', 'retention.outbox_days')`)[0]!.n).toBe(0);
  });
  it('ARCHA.51c: retention.daily is editable by the owner only inside the ledger\'s backstop bounds, and the API then uses it', async () => {
    const good = { enabled: true, gift: { points: 2, milestones: { 3: 1, 7: 4 }, cycle_days: 30, require_tree: true }, tasks: { points: 1, targets: { guess_1: 1, guess_3: 3, friend_guessed: 1, friends_guessed_3: 3, wish_1: 1, high_score: 2 } } };
    const p = await post('owner', { name: 'system.config_set', input: { key: 'retention.daily', value: good }, reason: 'raise the daily gift to 2 points' });
    expect((await post('owner', { confirm: p.json.token })).status).toBe(200);
    expect((await env.admin`select value from core.app_config where key = 'retention.daily'`)[0]!.value).toEqual(good);
    expect((await run('owner', 'system.config_list', {})).json.result.config.map((c: { key: string }) => c.key)).toContain('retention.daily');
    const bad: unknown[] = [
      { ...good, gift: { ...good.gift, points: 6 } },                       // above the ledger's per-grant backstop with the biggest bonus
      { ...good, gift: { ...good.gift, milestones: { 7: 8 } } },
      { ...good, gift: { ...good.gift, milestones: { zero: 1 } } },
      { ...good, gift: { ...good.gift, cycle_days: 3 } },
      { ...good, tasks: { ...good.tasks, points: 3 } },
      { ...good, tasks: { ...good.tasks, targets: { ...good.tasks.targets, guess_1: 0 } } },   // a zero target would be a free claim
      { ...good, tasks: { ...good.tasks, targets: { guess_1: 1 } } },
      { ...good, extra: 1 }, { enabled: 'yes' }, 5,
    ];
    for (const value of bad) expect((await run('owner', 'system.config_set', { key: 'retention.daily', value })).json.error, JSON.stringify(value)).toBe('INVALID_BODY');
  });
  it('status marks a failing schedule and a service that is down', async () => {
    await env.admin`insert into jobs.schedules(name, cron, next_run_at, last_run_at, last_status, last_error) values ('test.ok', '* * * * *', now(), now(), 'ok', null), ('test.bad', '* * * * *', now(), now(), 'failed', 'x')`;
    fakes.bot.up = false;
    try {
      const r = (await post('viewer', { name: 'system.status', input: {} })).json.result;
      expect(r.services).toEqual({ api: true, ledger: true, bot: false });
      expect(r.failedSchedules).toEqual(['test.bad']);
    } finally { fakes.bot.up = true; await env.admin`delete from jobs.schedules where name like 'test.%'`; }
  });
});

describe('extras', () => {
  it('a price change is refused unless it names the deployed PRICES_VERSION, and then the ledger is never called', async () => {
    const r = await run('owner', 'extras.prices_apply', { pricesVersion: '1999-01-01.1' });
    expect([r.status, r.json.error]).toEqual([409, 'PRICES_VERSION_MISMATCH']);
    expect(fakes.ledger.calls.filter((c) => c.method === 'syncPrices')).toHaveLength(0);
    expect((await run('owner', 'extras.prices_apply', { pricesVersion: PRICES_VERSION })).status).toBe(200);
  });
  it('promo codes are validated here before the ledger is asked', async () => {
    for (const input of [{ code: 'lower', rewardPoints: 5 }, { code: 'AB', rewardPoints: 5 }, { code: 'GOODCODE', rewardPoints: 0 }, { code: 'GOODCODE', rewardPoints: 101 }, { code: 'GOODCODE', rewardPoints: 5, maxUses: 0 }]) {
      expect((await run('owner', 'extras.promo_create', input)).json.error, JSON.stringify(input)).toBe('INVALID_BODY');
    }
    expect(fakes.ledger.calls.filter((c) => c.method === 'createPromo')).toHaveLength(0);
  });
  it('roles: a new role gives power at once, removing it takes it away; the last owner cannot be demoted or removed; two owners can swap', async () => {
    expect((await post('owner', { name: 'admin.roles_list', input: {} })).json.result.admins).toHaveLength(5);
    const t201 = await mkUser(env, 201, 'Target');
    expect((await call(env, 'POST', '/v1/admin/actions', { token: t201, body: { name: 'users.search', input: { q: '1' } } })).status).toBe(403);
    expect((await run('owner', 'admin.role_set', { userId: 201, role: 'moderator' })).status).toBe(200);
    expect((await call(env, 'POST', '/v1/admin/actions', { token: t201, body: { name: 'users.search', input: { q: '1' } } })).status).toBe(200);
    expect((await run('owner', 'admin.role_remove', { userId: 201 })).status).toBe(200);
    expect((await call(env, 'POST', '/v1/admin/actions', { token: t201, body: { name: 'users.search', input: { q: '1' } } })).status).toBe(403);
    expect((await run('owner', 'admin.role_remove', { userId: 201 })).json.error).toBe('NOT_FOUND');
    expect((await run('owner', 'admin.role_set', { userId: 9999999, role: 'viewer' })).json.error).toBe('NOT_FOUND');
    expect((await run('owner', 'admin.role_remove', { userId: STAFF_IDS.owner })).json.error).toBe('LAST_OWNER');
    expect((await run('owner', 'admin.role_set', { userId: STAFF_IDS.owner, role: 'moderator' })).json.error).toBe('LAST_OWNER');
    expect((await run('owner', 'admin.role_set', { userId: 201, role: 'superuser' })).json.error).toBe('INVALID_BODY');
    expect((await run('owner', 'admin.role_set', { userId: 201, role: 'owner' })).status).toBe(200);
    expect((await run('owner', 'admin.role_set', { userId: STAFF_IDS.owner, role: 'viewer' })).status).toBe(200);   // there is another owner now
    expect((await env.admin`select role from core.admin_users where user_id = ${STAFF_IDS.owner}`)[0]!.role).toBe('viewer');
  });
  it('the inbox shows only what is newer than the cursors and the failed schedules not yet seen', async () => {
    fakes.ledger.refunds = [4, 5, 6].map((id) => ({ id, telegramChargeId: `ch_${id}`, userId: 201, reason: null, status: 'requested', decidedBy: null, createdAt: '' }));
    fakes.ledger.flags = [{ id: 9, userId: 201, kind: 'velocity', score: 50, details: {}, status: 'open', createdAt: '' }];
    await env.admin`insert into jobs.schedules(name, cron, next_run_at, last_run_at, last_status, last_error) values ('test.bad', '* * * * *', now(), '2026-12-15T09:00:00Z', 'failed', 'x')`;
    try {
      const r = (await post('owner', { name: 'inbox.poll', input: { refund: 4, flag: 9 } })).json.result;
      expect(r.refunds.map((x: any) => x.id)).toEqual([5, 6]);
      expect(r.flags).toEqual([]);
      expect(r.failedSchedules.map((f: any) => f.key)).toEqual(['test.bad@2026-12-15T09:00:00.000Z']);
      const seen = (await post('owner', { name: 'inbox.poll', input: { failedSeen: ['test.bad@2026-12-15T09:00:00.000Z'] } })).json.result;
      expect(seen.failedSchedules).toEqual([]);
    } finally { await env.admin`delete from jobs.schedules where name like 'test.%'`; }
  });
});
