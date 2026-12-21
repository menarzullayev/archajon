import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PRICES_VERSION } from '@archajon/shared';
import { ALL_ACTIONS, ACTIONS } from '../src/admin/registry.ts';
import { STAFF_IDS, call, makeAdminEnv, mkUser, reset, seedQuestions, seedStaff, type AdminRoleName, type Env, type FakeBotAdmin, type FakeLedgerAdmin } from './helpers.ts';

let env: Env; let fakes: { ledger: FakeLedgerAdmin; bot: FakeBotAdmin }; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env, fakes } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });

export const PII = ['Zarina', 'zarina_u', 'Bobur', 'bobur_b', 'closed letter secret text', 'my secret payment problem text', 'reply words nobody else may read'];
let treeId = ''; let letterId = 0; let qid = 0;

beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_broadcasts, bot.broadcasts, bot.broadcast_deliveries, core.admin_users, core.notifications, core.content_reports, core.user_reports, core.moderation_actions cascade`;
  tokens = await seedStaff(env);
  await seedQuestions(env, 12);
  await env.admin`insert into core.users(id, first_name, username) values (201, 'Zarina', 'zarina_u'), (202, 'Bobur', 'bobur_b'), (203, 'Dilnoza', null), (204, 'Eldor', null), (205, 'Farida', null)`;
  treeId = (await env.admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (201, 'Zarina archa', 'friends') returning id`)[0]!.id;
  letterId = (await env.admin<{ id: number }[]>`insert into core.letters(tree_id, author_id, body) values (${treeId}, 202, 'closed letter secret text') returning id`)[0]!.id;
  qid = (await env.admin<{ id: number }[]>`select id from core.questions order by id limit 1`)[0]!.id;
  Object.assign(fakes.ledger, { calls: [], fail: null, refunds: [], flags: [], promoRows: [], priceChanges: [], adjustments: [], up: true });
  Object.assign(fakes.bot, { calls: [], fail: null, up: true });
  await env.admin`delete from jobs.schedules where name like 'test.%'`;
  // reset() truncates core.users CASCADE, which also empties feature_flags and app_config (they point at users): put back what the actions touch
  await env.admin`insert into core.feature_flags(key, enabled) values ('guest_mode', false), ('streaming', false) on conflict do nothing`;
  await env.admin`insert into core.app_config(key, value) values ('ui.maintenance', 'false') on conflict do nothing`;
});

const post = (role: AdminRoleName, body: Record<string, unknown>) => call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body });
/** low and medium run at once; a high action is prepared and then released with its token, like the bot does. */
async function run(role: AdminRoleName, name: string, input: Record<string, unknown> = {}, reason = 'checking the tools in a test') {
  const a = ACTIONS.get(name)!;
  const first = await post(role, { name, input, ...(a.risk === 'low' ? {} : { reason }) });
  if (first.json?.status === 'pending') return post(role, { confirm: first.json.token });
  return first;
}
const auditRows = (action: string) => env.admin`select actor_id, action, target_kind, target_id, details from core.audit_log where action = ${action} order by id`;

interface Scenario { role: AdminRoleName; input: Record<string, unknown> | (() => Record<string, unknown>); prep?: () => Promise<void>; check: (result: any) => void | Promise<void> }
/** one open marathon flag (id 1) on the tree owner 201; counts only, as the closer writes them */
async function seedMarathonFlag() {
  await env.admin`delete from core.marathons`;
  const [m] = await env.admin<{ id: number }[]>`insert into core.marathons(day, timezone, status) values (current_date - 1, 'Asia/Tashkent', 'closed') returning id`;
  await env.admin`insert into core.marathon_flags(marathon_id, owner_id, reason, details) values (${m!.id}, 201, 'burst', '{"guessers":12,"perMinute":11}'::jsonb)`;
}
// one open incident with a fixed id, for the incident scenarios (the table is emptied before each scenario)
const seedIncident = async () => { await env.admin`insert into ops.incidents (id, fingerprint, severity, service, title) overriding system value values (4242, 'test:scenario', 'critical', 'api', 'Test incident') on conflict (fingerprint) do nothing`; };
const S: Record<string, Scenario> = {
  'users.search': { role: 'moderator', input: { q: '@zarina_u' }, check: (r) => expect(r.users).toEqual([{ id: 201, name: 'Z***', username: 'z***', banned: false }]) },
  'users.card': { role: 'support', input: { userId: 201 }, check: (r) => expect(r).toMatchObject({ id: 201, name: 'Z***', username: 'z***', trees: 1, banned: false }) },
  'users.card_show': { role: 'support', input: { userId: 201 }, check: (r) => expect(r).toMatchObject({ id: 201, firstName: 'Zarina', username: 'zarina_u' }) },
  'users.ban': { role: 'moderator', input: { userId: 202, hours: 24 }, check: async (r) => { expect(r.actionId).toBeGreaterThan(0); expect((await env.admin`select banned_at from core.users where id = 202`)[0]!.banned_at).not.toBeNull(); } },
  'users.unban': {
    role: 'moderator', input: { userId: 202 }, prep: async () => { await env.admin`select core.record_moderation(101, 'ban', 'user', '202', 'prepared ban for the test', null, null, null)`; },
    check: async () => expect((await env.admin`select banned_at from core.users where id = 202`)[0]!.banned_at).toBeNull(),
  },
  'users.requests': { role: 'support', input: {}, prep: async () => { await env.admin`select core.request_deletion(203)`; await env.admin`select core.request_export(204)`; }, check: (r) => { expect(r.deletions.map((d: any) => d.userId)).toEqual([203]); expect(r.exports.map((d: any) => d.userId)).toEqual([204]); } },
  'users.force_deletion': { role: 'owner', input: { userId: 203 }, prep: async () => { await env.admin`select core.request_deletion(203)`; }, check: async (r) => { expect(r).toEqual({ deleted: true }); expect((await env.admin`select status from core.deletion_requests where user_id = 203`)[0]!.status).toBe('done'); } },
  'users.force_export': { role: 'support', input: { userId: 201 }, check: async (r) => { expect(r.duplicate).toBe(false); expect(await env.admin`select 1 from core.data_exports where user_id = 201 and status = 'requested'`).toHaveLength(1); } },
  'users.revoke_sessions': { role: 'support', input: { userId: 201 }, check: async () => expect((await env.admin`select sessions_revoked_at from core.users where id = 201`)[0]!.sessions_revoked_at).not.toBeNull() },
  'finance.refunds_list': { role: 'finance', input: {}, prep: async () => { fakes.ledger.refunds = [{ id: 4, telegramChargeId: 'ch_4', userId: 201, reason: 'oops', status: 'requested', decidedBy: null, createdAt: '2026-12-14T00:00:00.000Z' }]; }, check: (r) => expect(r.requests.map((x: any) => x.id)).toEqual([4]) },
  'finance.refund_approve': { role: 'finance', input: { id: 4 }, check: () => expect(fakes.ledger.calls.at(-1)).toEqual({ method: 'decideRefund', args: [4, STAFF_IDS.finance, 'approve'] }) },
  'finance.refund_reject': { role: 'finance', input: { id: 4 }, check: () => expect(fakes.ledger.calls.at(-1)).toEqual({ method: 'decideRefund', args: [4, STAFF_IDS.finance, 'reject'] }) },
  'finance.flags_list': { role: 'finance', input: {}, prep: async () => { fakes.ledger.flags = [{ id: 9, userId: 201, kind: 'velocity', score: 80, details: {}, status: 'open', createdAt: '2026-12-14T00:00:00.000Z' }]; await seedMarathonFlag(); }, check: (r) => { expect(r.flags).toHaveLength(1); expect(r.marathonFlags).toEqual([expect.objectContaining({ ownerId: 201, reason: 'burst', status: 'open', details: { guessers: 12, perMinute: 11 } })]); } },
  'finance.marathon_flag_review': { role: 'finance', input: { id: 1, status: 'confirmed' }, prep: async () => { await seedMarathonFlag(); }, check: async (r) => {
    expect(r).toEqual({ id: 1, status: 'confirmed' });
    expect(await env.admin`select status, reviewed_by::int as by from core.marathon_flags where id = 1`).toEqual([{ status: 'confirmed', by: STAFF_IDS.finance }]);
  } },
  'finance.flag_review': { role: 'finance', input: { id: 9, status: 'dismissed' }, check: () => expect(fakes.ledger.calls.at(-1)).toEqual({ method: 'reviewFlag', args: [9, STAFF_IDS.finance, 'dismissed'] }) },
  'finance.report_revenue': { role: 'viewer', input: { from: '2026-12-01', to: '2026-12-14' }, check: (r) => expect(r.revenue).toHaveLength(1) },
  'finance.report_subscriptions': { role: 'viewer', input: {}, check: (r) => expect(r.subscriptions[0]).toMatchObject({ kind: 'started' }) },
  'marketing.sources_report': { role: 'viewer', input: () => ({ from: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), to: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) }), prep: async () => { await env.admin`select core.record_source(201, 'tg')`; await env.admin`select core.record_source(202, 'tg')`; await env.admin`select core.record_source(203, 'yt_anna')`; }, check: (r) => expect(r.sources).toEqual([{ source: 'tg', starts: 2, trees: 1, purchases: 0, stars: 0 }, { source: 'yt_anna', starts: 1, trees: 0, purchases: 0, stars: 0 }]) },
  'finance.points_adjust': { role: 'owner', input: { userId: 201, amount: 5 }, check: () => { const a = fakes.ledger.adjustments[0]!; expect(a).toMatchObject({ userId: 201, delta: 5 }); expect(a.key).toMatch(/^adminadj:[0-9a-f-]{36}$/); expect(a.ref).toContain('checking the tools'); } },
  'content.reports_list': { role: 'viewer', input: {}, prep: async () => { await env.admin`select core.file_content_report(201, 'question', ${qid}, null, 'uz', 'typo', 'a typo here')`; }, check: (r) => expect(r.reports).toHaveLength(1) },
  'content.report_status': { role: 'moderator', input: () => ({ id: 1, status: 'fixed' }), prep: async () => { await env.admin`select core.file_content_report(201, 'question', ${qid}, null, 'uz', 'typo', null)`; await env.admin`select setval(pg_get_serial_sequence('core.content_reports', 'id'), 1, false)`; await env.admin`delete from core.content_reports`; await env.admin`select core.file_content_report(201, 'question', ${qid}, null, 'uz', 'typo', null)`; }, check: async () => expect((await env.admin`select status from core.content_reports where id = 1`)[0]!.status).toBe('fixed') },
  'content.question_hide': { role: 'moderator', input: () => ({ id: qid }), check: async () => expect((await env.admin`select active from core.questions where id = ${qid}`)[0]!.active).toBe(false) },
  'content.restriction_set': { role: 'moderator', input: { targetKind: 'topic', targetId: 'friends', countryCode: 'UZ', reason: 'seed check', restricted: true }, check: async () => expect((await env.admin`select lifted_at from core.content_restrictions where target_kind = 'topic' and target_id = 'friends' and country_code = 'UZ'`)[0]!.lifted_at).toBeNull() },
  'content.question_stats': { role: 'viewer', input: {}, prep: async () => { await env.admin`insert into core.question_stats(question_id, shown, correct, skipped) select id, 4, 2, 0 from core.questions order by id limit 1 on conflict do nothing`; }, check: (r) => expect(r.questions[0]).toMatchObject({ shown: 4, correct: 2, correctRate: 0.5 }) },
  'content.restriction_list': { role: 'viewer', input: {}, prep: async () => { await env.admin`insert into core.content_restrictions(target_kind, target_id, country_code, reason) values ('design', 'seed-d', 'UZ', 'seed') on conflict do nothing`; }, check: (r) => expect(r.restrictions.length).toBeGreaterThan(0) },
  'content.question_restore': { role: 'moderator', input: () => ({ id: qid }), prep: async () => { await env.admin`update core.questions set active = false where id = ${qid}`; }, check: async () => expect((await env.admin`select active from core.questions where id = ${qid}`)[0]!.active).toBe(true) },
  'content.blocklist_list': { role: 'viewer', input: {}, prep: async () => { await env.admin`insert into core.text_blocklist(pattern, kind) values ('badword', 'word') on conflict do nothing`; }, check: (r) => expect(r.rules.some((x: any) => x.pattern === 'badword')).toBe(true) },
  'content.blocklist_add': { role: 'moderator', input: { pattern: 'newbadword', kind: 'word', lang: null }, check: async (r) => { expect(r.id).toBeGreaterThan(0); expect((await env.admin`select core.text_blocked('a newbadword here', 'uz') as s`)[0]!.s).toBe('block'); } },
  'content.blocklist_toggle': { role: 'moderator', input: () => ({ id: 1, active: false }), prep: async () => { await env.admin`delete from core.text_blocklist`; await env.admin`select setval(pg_get_serial_sequence('core.text_blocklist', 'id'), 1, false)`; await env.admin`insert into core.text_blocklist(pattern, kind) values ('oldword', 'word')`; }, check: async () => expect((await env.admin`select active from core.text_blocklist where id = 1`)[0]!.active).toBe(false) },
  'content.legal_list': { role: 'finance', input: {}, check: (r) => expect(Array.isArray(r.documents)).toBe(true) },
  'content.legal_publish': { role: 'owner', input: { kind: 'terms', version: '2026-12-15', lang: 'uz', url: 'https://example.test/terms', effectiveAt: '2026-12-15T00:00:00.000Z' }, check: async (r) => expect((await env.admin`select 1 from core.legal_documents where id = ${r.id} and kind = 'terms' and version = '2026-12-15'`)).toHaveLength(1) },
  'moderation.reports_list': { role: 'moderator', input: {}, prep: async () => { await env.admin`insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (201, 'letter', ${String(letterId)}, 'abuse')`; }, check: (r) => expect(r.reports).toHaveLength(1) },
  'moderation.appeals_list': { role: 'moderator', input: {}, prep: async () => { await mkAppeal(); }, check: (r) => expect(r.appeals).toHaveLength(1) },
  'moderation.appeal_decide': { role: 'moderator', input: () => ({ id: 1, accept: true }), prep: async () => { await mkAppeal(); }, check: async () => expect((await env.admin`select status from core.moderation_appeals where id = 1`)[0]!.status).toBe('accepted') },
  'moderation.history': { role: 'support', input: { userId: 202 }, prep: async () => { await mkAppeal(); }, check: (r) => expect(r.actions[0]).toMatchObject({ kind: 'warn', subjectUserId: 202 }) },
  'moderation.letter_show': { role: 'moderator', input: () => ({ letterId }), prep: reportLetter, check: (r) => expect(r.body).toBe('closed letter secret text') },
  'moderation.media_show': { role: 'moderator', input: () => ({ letterId }), prep: async () => { await reportLetter(); await env.admin`insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (${letterId}, 'voice', 'AgADfile-id-123', 12, 34000)`; }, check: (r) => { expect(r).toEqual({ letterId, kind: 'voice', durationSec: 12, bytes: 34000 }); expect(JSON.stringify(r)).not.toContain('AgADfile'); } },
  'moderation.bulk_ban': { role: 'moderator', input: { userIds: [204, 205], hours: null }, check: async (r) => { expect(r.banned).toBe(2); expect((await env.admin`select count(*)::int as n from core.users where banned_at is not null and id in (204, 205)`)[0]!.n).toBe(2); } },
  'system.status': {
    role: 'viewer', input: {}, prep: async () => {
      await env.admin`insert into jobs.schedules(name, cron, next_run_at, last_run_at, last_status, last_error, locked_by, locked_at) values ('test.failing', '* * * * *', now(), now(), 'failed', 'boom', null, null)`;
      await env.admin`insert into jobs.backup_runs(kind, ok) values ('dump', true), ('dump', false)`;
    },
    check: (r) => { expect(r.services).toEqual({ api: true, ledger: true, bot: true }); expect(r.failedSchedules).toContain('test.failing'); expect(r.backups.find((b: any) => b.kind === 'dump')).toMatchObject({ failures7d: 1 }); },
  },
  'system.flags_list': { role: 'viewer', input: {}, check: (r) => expect(r.flags.map((f: any) => f.key)).toContain('guest_mode') },
  'system.flag_set': { role: 'owner', input: { key: 'guest_mode', enabled: true }, check: async () => expect((await env.admin`select enabled from core.feature_flags where key = 'guest_mode'`)[0]!.enabled).toBe(true) },
  'system.config_list': { role: 'viewer', input: {}, check: (r) => { expect(r.allowedKeys).toContain('ui.maintenance'); expect(r.config.some((c: any) => c.key === 'ui.maintenance')).toBe(true); } },
  'system.config_set': { role: 'owner', input: { key: 'ui.maintenance', value: true }, check: async () => { expect((await env.admin`select value from core.app_config where key = 'ui.maintenance' and scope = 'global'`)[0]!.value).toBe(true); expect((await env.admin`select changed_by from core.app_config_history where key = 'ui.maintenance' order by id desc limit 1`)[0]!.changed_by).toBe(STAFF_IDS.owner); } },
  'incidents.list': { role: 'owner', input: {}, prep: seedIncident, check: (r) => expect(r.incidents.map((x: { id: number }) => x.id)).toContain(4242) },
  'incidents.get': { role: 'owner', input: { id: 4242 }, prep: seedIncident, check: (r) => expect(r).toMatchObject({ id: 4242, title: 'Test incident', state: 'open' }) },
  'incidents.ack': { role: 'owner', input: { id: 4242, action: 'seen' }, prep: seedIncident, check: async () => expect((await env.admin`select state from ops.incidents where id = 4242`)[0]!.state).toBe('acknowledged') },
  'support.tickets_list': { role: 'support', input: {}, check: (r) => { expect(r.tickets).toHaveLength(1); expect(JSON.stringify(r)).not.toContain('secret payment'); } },
  'support.ticket_show': { role: 'support', input: { ticketId: 1 }, check: (r) => expect(r.thread[0].body).toBe('my secret payment problem text') },
  'support.reply': { role: 'support', input: { ticketId: 1, text: 'reply words nobody else may read' }, check: () => expect(fakes.bot.calls.at(-1)).toEqual({ method: 'reply', args: [1, 'reply words nobody else may read', STAFF_IDS.support] }) },
  'support.link_charge': { role: 'support', input: { ticketId: 1, chargeId: 'ch_77' }, check: () => expect(fakes.bot.calls.at(-1)).toEqual({ method: 'linkCharge', args: [1, 'ch_77'] }) },
  'support.close': { role: 'support', input: { ticketId: 1 }, check: () => expect(fakes.bot.calls.at(-1)).toEqual({ method: 'close', args: [1] }) },
  'extras.owner_stats': { role: 'viewer', input: { days: 7 }, check: (r) => { expect(r.live.users).toBeGreaterThanOrEqual(5); expect(r.live).toHaveProperty('newToday'); } },
  'extras.promo_list': { role: 'finance', input: {}, check: (r) => expect(r.promos).toEqual([]) },
  'extras.promo_create': { role: 'owner', input: { code: 'NEWYEAR27', rewardPoints: 5, maxUses: 100, validDays: 30 }, check: () => expect(fakes.ledger.calls.at(-1)).toMatchObject({ method: 'createPromo', args: [{ code: 'NEWYEAR27', rewardPoints: 5, maxUses: 100, by: STAFF_IDS.owner }] }) },
  'extras.promo_deactivate': { role: 'owner', input: { code: 'NEWYEAR27' }, check: () => expect(fakes.ledger.calls.at(-1)).toEqual({ method: 'deactivatePromo', args: ['NEWYEAR27', STAFF_IDS.owner] }) },
  // B4 item 6: the action only approves; nothing is queued until core.broadcast_tick runs (the worker does it every minute)
  'extras.broadcast': { role: 'owner', input: { text: 'Happy new year!' }, check: async (r) => {
    expect(r.status).toBe('approved');
    expect((await env.admin`select count(*)::int as n from core.notifications where kind = 'broadcast'`)[0]!.n).toBe(0);
    expect((await env.admin`select status, approved_by from bot.broadcasts where admin_broadcast_id = ${r.id}`)[0]).toMatchObject({ status: 'approved' });
  } },
  'extras.prices_apply': { role: 'owner', input: { pricesVersion: PRICES_VERSION }, check: () => expect(fakes.ledger.calls.at(-1)).toEqual({ method: 'syncPrices', args: [PRICES_VERSION, STAFF_IDS.owner] }) },
  'admin.view_log': { role: 'owner', input: {}, check: (r) => expect(r.entries).toEqual([]) },
  'admin.audit': { role: 'owner', input: {}, check: (r) => expect(Array.isArray(r.entries)).toBe(true) },
  'country.policies.list': { role: 'viewer', input: {}, check: (r) => expect(Array.isArray(r.policies)).toBe(true) },
  'country.policy.set': { role: 'owner', input: { country: 'XA', mode: 'allowed', note: null }, prep: async () => { await env.admin`insert into core.countries (code, name_en) values ('XA', 'Seed A') on conflict do nothing`; }, check: (r) => expect(r).toEqual({ country: 'XA', mode: 'allowed' }) },
  'country.age_rule.set': { role: 'owner', input: { country: '*', minAge: 13, purchaseMinAge: 16 }, check: (r) => expect(r.purchaseMinAge).toBe(16) },
  'admin.roles_list': { role: 'owner', input: {}, check: (r) => expect(r.admins.map((a: any) => a.role).sort()).toEqual(['finance', 'moderator', 'owner', 'support', 'viewer']) },
  'admin.role_set': { role: 'owner', input: { userId: 201, role: 'moderator' }, check: async () => expect((await env.admin`select role, granted_by from core.admin_users where user_id = 201`)[0]).toEqual({ role: 'moderator', granted_by: STAFF_IDS.owner }) },
  'admin.role_remove': { role: 'owner', input: { userId: 104 }, check: async () => expect(await env.admin`select 1 from core.admin_users where user_id = 104`).toHaveLength(0) },
  'inbox.poll': { role: 'owner', input: {}, prep: async () => { fakes.ledger.refunds = [{ id: 4, telegramChargeId: 'ch_4', userId: 201, reason: null, status: 'requested', decidedBy: null, createdAt: '' }]; await env.admin`select core.file_content_report(201, 'question', ${qid}, null, 'uz', 'typo', null)`; }, check: (r) => { expect(r.refunds.map((x: any) => x.id)).toEqual([4]); expect(r.contentReports).toHaveLength(1); } },
  'inbox.summary': { role: 'owner', input: {}, prep: async () => { await env.admin`select core.refresh_daily_report()`; }, check: (r) => { expect(r.newUsers).toBeGreaterThanOrEqual(5); expect(r.openTickets).toBe(1); expect(r.report.users.total).toBeGreaterThanOrEqual(5); expect(r.report.money).toMatchObject({ recent: { count: 2, stars: 54 }, total: { count: 2, stars: 54 }, refunds: { count: 0, stars: 0 } }); expect(Array.isArray(r.report.sources)).toBe(true); } },
};
async function mkAppeal() {
  await env.admin`select core.record_moderation(101, 'warn', 'user', '202', 'a warning for the appeal test', null, null, null)`;
  await env.admin`select core.file_appeal(1, 202, 'this warning was a mistake, please look again')`;
}
async function reportLetter() { await env.admin`insert into core.user_reports(reporter_id, target_kind, target_id, reason) values (201, 'letter', ${String(letterId)}, 'abuse')`; }

describe('every admin action, once, end to end (ARCHA.30): the effect, the audit row, the view log', () => {
  it('there is a scenario for every action of the registry and none for an action that does not exist', () => {
    expect(Object.keys(S).sort()).toEqual(ALL_ACTIONS.map((a) => a.name).sort());
  });

  it.each(Object.keys(S))('%s', async (name) => {
    const s = S[name]!; const a = ACTIONS.get(name)!;
    await s.prep?.();
    const input = typeof s.input === 'function' ? s.input() : s.input;
    const r = await run(s.role, name, input);
    expect([r.status, r.json?.error ?? r.json?.status], `${name} -> ${r.text}`).toEqual([200, 'done']);
    expect(r.json.action).toBe(name);
    await s.check(r.json.result);

    // the audit row: who, what, how, why
    const rows = await auditRows(`admin.${name}`);
    expect(rows, `${name} audit rows`).toHaveLength(1);
    expect(Number(rows[0]!.actor_id)).toBe(STAFF_IDS[s.role]);
    expect(rows[0]!.details).toMatchObject({ via: 'session', risk: a.risk, confirmed: a.risk === 'high' });
    if (a.risk !== 'low') expect(rows[0]!.details.reason).toBe('checking the tools in a test');
    // high risk: prepared first (audited), released once
    const prepared = await env.admin`select actor_id, details from core.audit_log where action = 'admin.prepare'`;
    expect(prepared).toHaveLength(a.risk === 'high' ? 1 : 0);
    if (a.risk === 'high') expect(await env.admin`select 1 from core.admin_pending where used_at is not null`).toHaveLength(1);
    // the view log: exactly the actions that show private data write it, with who and why
    const views = await env.admin`select actor_id, role, kind, reason from core.admin_view_log`;
    if (a.reveals) {
      expect(views, `${name} view log`).toHaveLength(1);
      expect(views[0]).toMatchObject({ actor_id: STAFF_IDS[s.role], role: s.role, kind: a.reveals, reason: 'checking the tools in a test' });
    } else expect(views, `${name} must not write a view log`).toHaveLength(0);
    // no personal data and no support text in anything that is written down about the action
    const written = JSON.stringify(await env.admin`select * from core.audit_log`) + JSON.stringify(views);
    for (const p of PII) expect(written, `${name} leaks "${p}"`).not.toContain(p);
  });
});
