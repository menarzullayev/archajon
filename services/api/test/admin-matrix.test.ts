import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALL_ACTIONS } from '../src/admin/registry.ts';
import { ADMIN_ROLES } from '../src/admin/types.ts';
import { STAFF_IDS, call, makeAdminEnv, mkUser, reset, seedStaff, type AdminRoleName, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

/**
 * ARCHA.30: the ROLE x ACTION permission matrix, written out BY HAND. The code's own table (each action's `roles` in src/admin/actions) is compared
 * with it, and then every role is tried against every action through both doors. Add an action and this file fails until the matrix is decided.
 */
const O = 'owner', M = 'moderator', S = 'support', V = 'viewer', F = 'finance';
type R = AdminRoleName;
const ALL: R[] = [O, M, S, V, F];
const MATRIX: Record<string, { risk: 'low' | 'medium' | 'high'; roles: R[] }> = {
  // users
  'users.search': { risk: 'low', roles: [O, M, S, F] },
  'users.card': { risk: 'low', roles: [O, M, S, F] },
  'users.card_show': { risk: 'medium', roles: [O, M, S] },
  'users.ban': { risk: 'medium', roles: [O, M] },
  'users.unban': { risk: 'medium', roles: [O, M] },
  'users.requests': { risk: 'low', roles: [O, M, S] },
  'users.force_deletion': { risk: 'high', roles: [O] },
  'users.force_export': { risk: 'medium', roles: [O, S] },
  'users.revoke_sessions': { risk: 'medium', roles: [O, M, S] },
  // finance
  'finance.refunds_list': { risk: 'low', roles: [O, F, S] },
  'finance.refund_approve': { risk: 'high', roles: [O, F] },
  'finance.refund_reject': { risk: 'medium', roles: [O, F] },
  'finance.flags_list': { risk: 'low', roles: [O, F] },
  'finance.flag_review': { risk: 'medium', roles: [O, F] },
  'finance.marathon_flag_review': { risk: 'medium', roles: [O, F] },
  'finance.report_revenue': { risk: 'low', roles: [O, F, V] },
  'finance.report_subscriptions': { risk: 'low', roles: [O, F, V] },
  'finance.points_adjust': { risk: 'high', roles: [O] },
  // marketing
  'marketing.sources_report': { risk: 'low', roles: [O, F, V] },
  // content
  'content.reports_list': { risk: 'low', roles: [O, M, S, V] },
  'content.report_status': { risk: 'medium', roles: [O, M] },
  'content.restriction_set': { risk: 'medium', roles: [O, M] },
  'content.restriction_list': { risk: 'low', roles: [O, M, S, V] },
  'content.question_stats': { risk: 'low', roles: [O, M, S, V] },
  'content.question_hide': { risk: 'medium', roles: [O, M] },
  'content.question_restore': { risk: 'medium', roles: [O, M] },
  'content.blocklist_list': { risk: 'low', roles: [O, M, S, V] },
  'content.blocklist_add': { risk: 'medium', roles: [O, M] },
  'content.blocklist_toggle': { risk: 'medium', roles: [O, M] },
  'content.legal_list': { risk: 'low', roles: ALL },
  'content.legal_publish': { risk: 'high', roles: [O] },
  // moderation
  'moderation.reports_list': { risk: 'low', roles: [O, M] },
  'moderation.appeals_list': { risk: 'low', roles: [O, M] },
  'moderation.appeal_decide': { risk: 'medium', roles: [O, M] },
  'moderation.history': { risk: 'low', roles: [O, M, S] },
  'moderation.letter_show': { risk: 'medium', roles: [O, M] },
  'moderation.media_show': { risk: 'medium', roles: [O, M] },
  'moderation.bulk_ban': { risk: 'high', roles: [O, M] },
  // system
  'system.status': { risk: 'low', roles: ALL },
  'system.flags_list': { risk: 'low', roles: ALL },
  'system.flag_set': { risk: 'medium', roles: [O] },
  'system.config_list': { risk: 'low', roles: [O, V] },
  'system.config_set': { risk: 'high', roles: [O] },
  // support
  'support.tickets_list': { risk: 'low', roles: [O, S] },
  'support.ticket_show': { risk: 'medium', roles: [O, S] },
  'support.reply': { risk: 'medium', roles: [O, S] },
  'support.link_charge': { risk: 'medium', roles: [O, S] },
  'support.close': { risk: 'medium', roles: [O, S] },
  'incidents.list': { risk: 'low', roles: [O] },
  'incidents.get': { risk: 'low', roles: [O] },
  'incidents.ack': { risk: 'low', roles: [O] },
  // extras
  'extras.owner_stats': { risk: 'low', roles: [O, V] },
  'extras.promo_list': { risk: 'low', roles: [O, F] },
  'extras.promo_create': { risk: 'medium', roles: [O] },
  'extras.promo_deactivate': { risk: 'medium', roles: [O] },
  'extras.broadcast': { risk: 'high', roles: [O] },
  'extras.prices_apply': { risk: 'high', roles: [O] },
  // platform: view log, audit, roles, the bot's inbox
  'admin.view_log': { risk: 'low', roles: [O] },
  'admin.audit': { risk: 'low', roles: [O] },
  // G17 / G10: the country policy and the purchase age (services/api/src/admin/actions/policy.ts)
  'country.policies.list': { risk: 'low', roles: [O, V] },
  'country.policy.set': { risk: 'medium', roles: [O] },
  'country.age_rule.set': { risk: 'medium', roles: [O] },
  'admin.roles_list': { risk: 'low', roles: [O] },
  'admin.role_set': { risk: 'high', roles: [O] },
  'admin.role_remove': { risk: 'high', roles: [O] },
  'inbox.poll': { risk: 'low', roles: [O] },
  'inbox.summary': { risk: 'low', roles: [O] },
};
const NAMES = Object.keys(MATRIX);

let env: Env; let tokens: Record<R, string>; let stranger: string;
beforeAll(async () => { env = (await makeAdminEnv()).env; });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); tokens = await seedStaff(env); stranger = await mkUser(env, 999, 'Stranger'); await env.admin`truncate core.audit_log, core.rate_limit_counters`; });

/** An input every strict schema refuses: an ALLOWED role reaches validation (400), a DENIED role is stopped before it (403). That tells the gate from the effect without running any effect. */
const PROBE = { input: { __probe: true }, reason: 'matrix probe' };
const viaSession = (role: R | 'stranger', name: string) => call(env, 'POST', '/v1/admin/actions', { token: role === 'stranger' ? stranger : tokens[role], body: { name, ...PROBE } });
const viaBot = (actor: number, name: string) => internalCall(env, 'POST', '/internal/admin/actions', { actor, name, ...PROBE });

describe('the matrix written here equals the matrix in the code', () => {
  it('the same actions exist: none missing from the written matrix, none extra', () => {
    expect(ALL_ACTIONS.map((a) => a.name).sort()).toEqual([...NAMES].sort());
  });
  it('every action has the same risk level and the same roles as written here; the five roles are exactly the ones of the migration', () => {
    expect([...ADMIN_ROLES].sort()).toEqual(['finance', 'moderator', 'owner', 'support', 'viewer']);
    for (const a of ALL_ACTIONS) {
      expect(a.risk, `${a.name} risk`).toBe(MATRIX[a.name]!.risk);
      expect([...a.roles].sort(), `${a.name} roles`).toEqual([...MATRIX[a.name]!.roles].sort());
    }
  });
  it('every action that can change or show something sensitive has at least a reason (medium+) and every high action is owner-led', () => {
    for (const [name, m] of Object.entries(MATRIX)) {
      if (m.risk === 'high') expect(m.roles.includes(O), name).toBe(true);
      if (m.risk !== 'low') expect(m.roles.includes(V), `viewer may not do ${name}`).toBe(false);   // a viewer only reads
    }
    for (const a of ALL_ACTIONS.filter((x) => x.reveals)) expect(a.risk, `${a.name} shows private data`).not.toBe('low');
  });
});

describe('ROLE x ACTION through the web-panel door: allowed -> reaches validation, denied -> 403 before anything else', () => {
  for (const role of ALL) {
    it(`${role} against all ${NAMES.length} actions`, async () => {
      for (const name of NAMES) {
        const r = await viaSession(role, name);
        const allowed = MATRIX[name]!.roles.includes(role);
        expect([r.status, r.json.error], `${role} ${name}`).toEqual(allowed ? [400, 'INVALID_BODY'] : [403, 'FORBIDDEN']);
      }
    });
  }
  it('a person who is not staff is refused everywhere, an unknown action name is refused as unknown to staff and as forbidden to a stranger', async () => {
    for (const name of NAMES) expect([(await viaSession('stranger', name)).status, name]).toEqual([403, name]);
    expect((await viaSession(O, 'users.nope')).json.error).toBe('UNKNOWN_ACTION');
    expect((await viaSession('stranger', 'users.nope')).json.error).toBe('FORBIDDEN');
  });
  it('a denial by a staff member is written to the audit log (who tried what); a stranger leaves no row, an allowed role failing validation leaves none either', async () => {
    await viaSession(S, 'users.ban');
    await viaSession('stranger', 'users.ban');
    await viaSession(M, 'users.ban');   // allowed: 400 at validation
    const rows = await env.admin`select actor_id, action, details from core.audit_log`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: STAFF_IDS.support, action: 'admin.denied', details: { attempted: 'users.ban', role: 'support', via: 'session' } });
  });
  it('GET /v1/admin/actions lists exactly the actions of the caller\'s role with their risk; a stranger gets 403', async () => {
    for (const role of ALL) {
      const r = await call(env, 'GET', '/v1/admin/actions', { token: tokens[role] });
      expect(r.status).toBe(200);
      expect(r.json.role).toBe(role);
      const want = NAMES.filter((n) => MATRIX[n]!.roles.includes(role)).sort();
      expect(r.json.actions.map((a: { name: string }) => a.name).sort(), role).toEqual(want);
      for (const a of r.json.actions as { name: string; risk: string }[]) expect(a.risk).toBe(MATRIX[a.name]!.risk);
    }
    expect((await call(env, 'GET', '/v1/admin/actions', { token: stranger })).status).toBe(403);
  });
});

describe('ROLE x ACTION through the bot\'s door: only an owner, whatever the bot says', () => {
  it('the owner passes exactly as on the web; every other role is refused for EVERY action, even the ones their role may do on the web', async () => {
    for (const name of NAMES) expect([(await viaBot(STAFF_IDS.owner, name)).status, name], `owner ${name}`).toEqual([400, name]);
    for (const role of [M, S, V, F] as R[]) {
      for (const name of NAMES) {
        const r = await viaBot(STAFF_IDS[role], name);
        expect([r.status, r.json.error], `${role} ${name} via the bot`).toEqual([403, 'FORBIDDEN']);
      }
    }
  });
  it('a person who is not staff is refused; an actor the bot invents leaves no trace; the bot cannot confirm a token of somebody else', async () => {
    expect((await viaBot(999, 'users.search')).status).toBe(403);
    expect((await viaBot(123456789, 'users.search')).status).toBe(403);
    expect(await env.admin`select 1 from core.audit_log where actor_id in (999, 123456789)`).toHaveLength(0);
    const rows = await env.admin`select actor_id, details from core.audit_log where action = 'admin.denied'`;
    expect(rows).toHaveLength(0);   // no staff row for these ids: nothing to attribute
  });
  it('a non-owner staff member refused on the bot door leaves one audit row with via=bot', async () => {
    await viaBot(STAFF_IDS.moderator, 'users.search');
    const rows = await env.admin`select actor_id, action, details from core.audit_log`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: STAFF_IDS.moderator, action: 'admin.denied', details: { attempted: 'users.search', role: 'moderator', via: 'bot' } });
  });
  it('the bot door needs the HMAC: no signature, a wrong key and a stale timestamp are 401 before any role is looked at', async () => {
    const body = { actor: STAFF_IDS.owner, name: 'users.search', input: { q: 'x' } };
    expect((await call(env, 'POST', '/internal/admin/actions', { body })).status).toBe(401);
    expect((await internalCall(env, 'POST', '/internal/admin/actions', body, { key: 'some-other-hmac-key-1234' })).status).toBe(401);
    expect((await internalCall(env, 'POST', '/internal/admin/actions', body, { ts: Math.floor(env.clock.ms / 1000) - 60 })).status).toBe(401);
    expect((await internalCall(env, 'POST', '/internal/admin/actions', { ...body, extra: 1 })).status).toBe(400);   // strict body
  });
});
