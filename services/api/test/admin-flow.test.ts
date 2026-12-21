import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signSession } from '../src/auth.ts';
import { UpstreamError } from '../src/admin/ports.ts';
import { PENDING_MINUTES } from '../src/admin/runner.ts';
import { SESSION_KEY, STAFF_IDS, call, login, makeAdminEnv, mkUser, reset, seedStaff, type AdminRoleName, type Env, type FakeBotAdmin, type FakeLedgerAdmin } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env; let fakes: { ledger: FakeLedgerAdmin; bot: FakeBotAdmin }; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env, fakes } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_broadcasts, bot.broadcasts, bot.broadcast_deliveries, core.admin_users, core.notifications cascade`;
  tokens = await seedStaff(env);
  await env.admin`insert into core.users(id, first_name) values (201, 'Target'), (202, 'Other')`;
  fakes.ledger.calls.length = 0; fakes.ledger.fail = null; fakes.ledger.adjustments.length = 0;
});
const post = (role: AdminRoleName, body: Record<string, unknown>, headers?: Record<string, string>) => call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body, ...(headers ? { headers } : {}) });
const pendingRow = async (token: string) => (await env.admin`select * from core.admin_pending where token = ${token}`)[0]!;
const banned = async (id: number) => (await env.admin`select banned_at is not null as b from core.users where id = ${id}`)[0]!.b as boolean;

describe('reason: medium and high actions need one, low ones do not', () => {
  it('no reason, an empty one and a two-letter one are refused with REASON_REQUIRED and change nothing', async () => {
    for (const reason of [undefined, '', '  ', 'ab']) {
      const r = await post('moderator', { name: 'users.ban', input: { userId: 201, hours: 1 }, ...(reason === undefined ? {} : { reason }) });
      expect([r.status, r.json.error], String(reason)).toEqual([400, 'REASON_REQUIRED']);
    }
    expect(await banned(201)).toBe(false);
    expect(await env.admin`select 1 from core.audit_log where action = 'admin.users.ban'`).toHaveLength(0);
    // a high action refuses before it even prepares
    expect((await post('owner', { name: 'finance.points_adjust', input: { userId: 201, amount: 5 } })).json.error).toBe('REASON_REQUIRED');
    expect(await env.admin`select 1 from core.admin_pending`).toHaveLength(0);
  });
  it('a low action runs without a reason; a reason of 3 characters is enough for a medium one and 300 is the longest', async () => {
    expect((await post('moderator', { name: 'users.search', input: { q: '201' } })).status).toBe(200);
    expect((await post('moderator', { name: 'users.ban', input: { userId: 201, hours: 1 }, reason: 'abc' })).status).toBe(200);
    expect((await post('moderator', { name: 'users.ban', input: { userId: 202, hours: 1 }, reason: 'x'.repeat(301) })).json.error).toBe('INVALID_BODY');   // refused with the body itself
  });
  it('the reason is trimmed and stored in the audit row, not anywhere else', async () => {
    await post('moderator', { name: 'users.ban', input: { userId: 201, hours: 1 }, reason: '   spam in letters   ' });
    expect((await env.admin`select details from core.audit_log where action = 'admin.users.ban'`)[0]!.details.reason).toBe('spam in letters');
  });
});

describe('two-step confirmation: prepared by one person, released once, inside 5 minutes, exactly as prepared', () => {
  const prepare = async (role: AdminRoleName = 'owner', userId = 201, amount = 5) => {
    const r = await post(role, { name: 'finance.points_adjust', input: { userId, amount }, reason: 'compensation after a failed job' });
    expect([r.status, r.json.status], r.text).toEqual([200, 'pending']);
    return r.json as { token: string; expiresAt: string; preview: unknown; action: string; risk: string };
  };
  it('a high action is never run by the first call: it answers with a token, an expiry 5 minutes ahead and a preview, and nothing happened yet', async () => {
    const p = await prepare();
    expect(p).toMatchObject({ action: 'finance.points_adjust', risk: 'high', preview: { userId: 201, amount: 5 } });
    expect(Date.parse(p.expiresAt) - Date.now()).toBeGreaterThan((PENDING_MINUTES - 1) * 60_000);
    expect(Date.parse(p.expiresAt) - Date.now()).toBeLessThanOrEqual(PENDING_MINUTES * 60_000);
    expect(fakes.ledger.adjustments).toHaveLength(0);
    expect((await pendingRow(p.token)).used_at).toBeNull();
  });
  it('the second call releases it once; a repeat of the same token is refused and the effect did not happen twice', async () => {
    const p = await prepare();
    const ok = await post('owner', { confirm: p.token });
    expect([ok.status, ok.json.status]).toEqual([200, 'done']);
    expect(fakes.ledger.adjustments).toHaveLength(1);
    const again = await post('owner', { confirm: p.token });
    expect([again.status, again.json.error]).toEqual([409, 'CONFIRM_INVALID']);
    expect(fakes.ledger.adjustments).toHaveLength(1);
  });
  it('two releases at the very same moment: exactly one runs', async () => {
    const p = await prepare();
    const rs = await Promise.all(Array.from({ length: 6 }, () => post('owner', { confirm: p.token })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.json.error === 'CONFIRM_INVALID')).toHaveLength(5);
    expect(fakes.ledger.adjustments).toHaveLength(1);
  });
  it('an expired token (5 minutes passed) is refused and nothing runs', async () => {
    const p = await prepare();
    await env.admin`update core.admin_pending set created_at = now() - interval '10 minutes', expires_at = now() - interval '1 second' where token = ${p.token}`;
    const r = await post('owner', { confirm: p.token });
    expect([r.status, r.json.error]).toEqual([409, 'CONFIRM_INVALID']);
    expect(fakes.ledger.adjustments).toHaveLength(0);
  });
  it('the token belongs to the person who prepared it: another owner (web or bot) cannot release it', async () => {
    await env.admin`insert into core.users(id, first_name) values (110, 'Second owner') on conflict do nothing`;
    await env.admin`insert into core.admin_users(user_id, role) values (110, 'owner')`;
    const second = signSession(110, env.clock.ms, 900, SESSION_KEY);
    const p = await prepare();
    expect((await call(env, 'POST', '/v1/admin/actions', { token: second, body: { confirm: p.token } })).json.error).toBe('CONFIRM_INVALID');
    expect((await internalCall(env, 'POST', '/internal/admin/actions', { actor: 110, confirm: p.token })).json.error).toBe('CONFIRM_INVALID');
    expect(fakes.ledger.adjustments).toHaveLength(0);
    expect((await pendingRow(p.token)).used_at).toBeNull();   // the owner can still release it
    expect((await post('owner', { confirm: p.token })).status).toBe(200);
  });
  it('the web panel prepares and the bot releases (and the other way round) for the same person: the token is the person\'s, not the door\'s', async () => {
    const r = await internalCall(env, 'POST', '/internal/admin/actions', { actor: STAFF_IDS.owner, name: 'finance.points_adjust', input: { userId: 201, amount: 3 }, reason: 'bot prepared this one' });
    expect(r.json.status).toBe('pending');
    expect((await post('owner', { confirm: r.json.token })).json.status).toBe('done');
    expect((await env.admin`select details from core.audit_log where action = 'admin.finance.points_adjust'`)[0]!.details).toMatchObject({ via: 'session', confirmed: true });
  });
  it('what runs is what was prepared: input and reason sent with the confirmation are ignored; a different action name burns the token', async () => {
    const p = await prepare('owner', 201, 5);
    const r = await post('owner', { confirm: p.token, name: 'finance.points_adjust', input: { userId: 202, amount: 500 }, reason: 'something else entirely' });
    expect(r.status).toBe(200);
    expect(fakes.ledger.adjustments).toEqual([expect.objectContaining({ userId: 201, delta: 5 })]);
    expect(fakes.ledger.adjustments[0]!.ref).toContain('compensation after a failed job');
    const q = await prepare('owner', 201, 6);
    expect((await post('owner', { confirm: q.token, name: 'users.force_deletion' })).json.error).toBe('CONFIRM_INVALID');
    expect((await post('owner', { confirm: q.token })).json.error).toBe('CONFIRM_INVALID');   // burned: a mismatched release cannot be retried
  });
  it('a malformed token is refused without touching the database; cancel drops a pending action and cannot be undone', async () => {
    for (const bad of ['nope', '123', "'; drop table core.admin_pending;--"]) expect((await post('owner', { confirm: bad })).json.error, bad).toBe('CONFIRM_INVALID');
    const p = await prepare();
    expect((await post('owner', { cancel: p.token })).json).toEqual({ status: 'cancelled' });
    expect((await post('owner', { confirm: p.token })).json.error).toBe('CONFIRM_INVALID');
    expect((await post('owner', { cancel: p.token })).json.error).toBe('CONFIRM_INVALID');   // twice
    expect((await post('owner', { cancel: 'zzz' })).json.error).toBe('CONFIRM_INVALID');
    expect(await env.admin`select 1 from core.audit_log where action = 'admin.cancel'`).toHaveLength(1);
    expect(fakes.ledger.adjustments).toHaveLength(0);
  });
  it('somebody else cannot cancel a token either', async () => {
    const p = await prepare();
    expect((await post('finance', { cancel: p.token })).json.error).toBe('CONFIRM_INVALID');
    expect((await pendingRow(p.token)).cancelled_at).toBeNull();
  });
  it('the role is checked again at release time: a person demoted between the two steps cannot finish the action', async () => {
    const p = await post('finance', { name: 'finance.refund_approve', input: { id: 4 }, reason: 'approved after a check' });
    expect(p.json.status).toBe('pending');
    await env.admin`update core.admin_users set role = 'viewer' where user_id = ${STAFF_IDS.finance}`;
    const r = await post('finance', { confirm: p.json.token });
    expect([r.status, r.json.error]).toEqual([403, 'FORBIDDEN']);
    expect(fakes.ledger.calls.filter((c) => c.method === 'decideRefund')).toHaveLength(0);
  });
  it('a medium action may be prepared (the bot always does) and is released the same way; without prepare it runs at once', async () => {
    const p = await post('moderator', { name: 'users.ban', input: { userId: 201, hours: 2 }, reason: 'prepared ban', prepare: true });
    expect(p.json).toMatchObject({ status: 'pending', risk: 'medium' });
    expect(await banned(201)).toBe(false);
    expect((await post('moderator', { confirm: p.json.token })).json.status).toBe('done');
    expect(await banned(201)).toBe(true);
    expect((await post('moderator', { name: 'users.ban', input: { userId: 202, hours: 2 }, reason: 'direct ban' })).json.status).toBe('done');
    expect(await banned(202)).toBe(true);
  });
  it('every pending row and every release is in the audit log, with the right person', async () => {
    const p = await prepare();
    await post('owner', { confirm: p.token });
    const rows = await env.admin`select actor_id, action, details from core.audit_log order by id`;
    expect(rows.map((r) => r.action)).toEqual(['admin.prepare', 'admin.finance.points_adjust']);
    expect(rows.every((r) => Number(r.actor_id) === STAFF_IDS.owner)).toBe(true);
  });
});

describe('input and failures', () => {
  it('a bad input is refused by the action\'s own schema (strict: unknown fields, wrong types, out of range) before anything runs', async () => {
    for (const input of [{ userId: '201' }, { userId: 201, hours: 0 }, { userId: 201, hours: 1, extra: 1 }, { userId: -1 }, {}]) {
      const r = await post('moderator', { name: 'users.ban', input, reason: 'bad input test' });
      expect([r.status, r.json.error], JSON.stringify(input)).toEqual([400, 'INVALID_BODY']);
    }
    expect((await post('moderator', { input: {} })).json.error).toBe('UNKNOWN_ACTION');
    expect((await call(env, 'POST', '/v1/admin/actions', { token: tokens.owner, raw: '{nope' })).json.error).toBe('INVALID_JSON');
    expect((await post('owner', { name: 'users.search', input: { q: 'x' }, surprise: 1 })).json.error).toBe('INVALID_BODY');
  });
  it('a ledger refusal comes back with the ledger\'s own code and status and is audited as failed; an unreachable ledger is 502 and also audited', async () => {
    const { LedgerError } = await import('../src/ledger-client.ts');
    fakes.ledger.fail = new LedgerError(409, 'POINTS_USED');
    const p = await post('finance', { name: 'finance.refund_approve', input: { id: 4 }, reason: 'approving the refund' });
    const r = await post('finance', { confirm: p.json.token });
    expect([r.status, r.json.error]).toEqual([409, 'POINTS_USED']);
    fakes.ledger.fail = new UpstreamError('ECONNREFUSED 10.0.0.1');
    const p2 = await post('finance', { name: 'finance.refund_approve', input: { id: 5 }, reason: 'approving the refund again' });
    const r2 = await post('finance', { confirm: p2.json.token });
    expect([r2.status, r2.json.error]).toEqual([502, 'PAYMENT_UNAVAILABLE']);
    expect(JSON.stringify(r2.json)).not.toContain('10.0.0.1');
    const failed = await env.admin`select details from core.audit_log where action = 'admin.failed' order by id`;
    expect(failed.map((f) => f.details.error)).toEqual(['POINTS_USED', 'UpstreamError']);
    expect(await env.admin`select 1 from core.audit_log where action = 'admin.finance.refund_approve'`).toHaveLength(0);   // a failed action leaves no "done" row
  });
  it('a database refusal inside an action rolls the whole action back: no half effect, no audit row', async () => {
    const r = await post('moderator', { name: 'users.ban', input: { userId: 9999999, hours: 1 }, reason: 'banning nobody' });
    expect([r.status, r.json.error]).toEqual([404, 'NOT_FOUND']);
    expect(await env.admin`select 1 from core.audit_log where action = 'admin.users.ban'`).toHaveLength(0);
    expect(await env.admin`select 1 from core.moderation_actions`).toHaveLength(0);
  });
  it('actions that need a service the API does not have answer 503 NOT_CONFIGURED', async () => {
    const { makeEnv, seedStaff: seed } = await import('./helpers.ts');
    const bare = await makeEnv();
    try {
      const t = await seed(bare);
      const r = await call(bare, 'POST', '/v1/admin/actions', { token: t.finance, body: { name: 'finance.refunds_list', input: {} } });
      expect([r.status, r.json.error]).toEqual([503, 'NOT_CONFIGURED']);
      expect((await call(bare, 'POST', '/v1/admin/actions', { token: t.support, body: { name: 'support.tickets_list', input: {} } })).json.error).toBe('NOT_CONFIGURED');
      expect((await call(bare, 'POST', '/v1/admin/actions', { token: t.viewer, body: { name: 'system.status', input: {} } })).status).toBe(200);   // reports the services as down instead of failing
      expect((await call(bare, 'POST', '/v1/admin/actions', { token: t.viewer, body: { name: 'system.status', input: {} } })).json.result.services).toEqual({ api: true, ledger: false, bot: false });
    } finally { await bare.close(); }
  });
  it('the trace id of the request is kept on the audit row', async () => {
    await post('moderator', { name: 'users.ban', input: { userId: 201, hours: 1 }, reason: 'with a trace' }, { 'x-request-id': 'trace-abcdef-123' });
    expect((await env.admin`select trace_id from core.audit_log where action = 'admin.users.ban'`)[0]!.trace_id).toBe('trace-abcdef-123');
  });
  it('an admin who calls too often is throttled (120 a minute) and a stranger is not counted', async () => {
    // the limit counts per wall-clock minute (core.hit_rate_limit): a slow runner can cross a minute boundary mid-loop, so allow two windows' worth of calls
    let throttled = false;
    for (let i = 0; i < 2 * 120 + 1 && !throttled; i++) throttled = (await post('viewer', { name: 'system.flags_list', input: {} })).status === 429;
    expect(throttled).toBe(true);
    expect((await post('owner', { name: 'system.flags_list', input: {} })).status).toBe(200);   // per person
  });
});

describe('sessions: revoking them really ends the person\'s tokens', () => {
  it('a token issued before the revoke is refused with 401; a fresh login after it works', async () => {
    const old = await mkUser(env, 301, 'Revoke me');
    expect((await call(env, 'GET', '/v1/me', { token: old })).status).toBe(200);
    env.clock.ms += 5000;
    expect((await post('support', { name: 'users.revoke_sessions', input: { userId: 301 }, reason: 'the phone was stolen' })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: old })).json.error).toBe('UNAUTHORIZED');
    env.clock.ms += 5000;
    const again = await login(env, { id: 301, first_name: 'Revoke me' });
    expect(again.status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: again.token })).status).toBe(200);
    expect((await call(env, 'GET', '/v1/me', { token: signSession(302, env.clock.ms, 900, SESSION_KEY) })).status).toBe(401);   // unrelated person untouched: no such user
  });
});
