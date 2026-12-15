import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { STAFF_IDS, call, makeAdminEnv, reset, seedStaff, type AdminRoleName, type Env } from './helpers.ts';

// ARCHA.35: marathon fraud flags in the admin tools. Detection is tested in SQL (packages/db/tests/v12_visibility_marathon_flags_test.sql).
let env: Env; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_users`;
  tokens = await seedStaff(env);
  await env.admin`delete from core.marathons`;
  await env.admin`insert into core.users(id, first_name) values (201, 'Owner201'), (202, 'Owner202') on conflict do nothing`;
  const [m] = await env.admin<{ id: number }[]>`insert into core.marathons(day, timezone, status) values (current_date - 1, 'Asia/Tashkent', 'closed') returning id`;
  await env.admin`insert into core.marathon_flags(marathon_id, owner_id, reason, details) values
    (${m!.id}, 201, 'fresh_accounts', '{"guessers":8,"fresh":7}'::jsonb), (${m!.id}, 202, 'burst', '{"guessers":12,"perMinute":11}'::jsonb)`;
});

const post = (role: AdminRoleName, name: string, input: Record<string, unknown>, reason?: string) =>
  call(env, 'POST', '/v1/admin/actions', { token: tokens[role], body: { name, input, ...(reason ? { reason } : {}) } });
const states = async () => env.admin`select owner_id::int as o, status, reviewed_by::int as by, reviewed_at is not null as at from core.marathon_flags order by id`;

describe('finance.marathon_flag_review and the flags list', () => {
  it('the list shows open flags with counts only, newest first, and follows the status filter', async () => {
    const open = await post('finance', 'finance.flags_list', {});
    expect(open.status).toBe(200);
    expect(open.json.result.marathonFlags.map((f: { ownerId: number; reason: string; details: unknown; status: string }) => [f.ownerId, f.reason, f.details, f.status])).toEqual([
      [202, 'burst', { guessers: 12, perMinute: 11 }, 'open'], [201, 'fresh_accounts', { guessers: 8, fresh: 7 }, 'open'],
    ]);
    expect(JSON.stringify(open.json)).not.toMatch(/Owner20|firstName|username/);
    await post('finance', 'finance.marathon_flag_review', { id: 1, status: 'dismissed' }, 'a class of friends, checked');
    expect((await post('finance', 'finance.flags_list', {})).json.result.marathonFlags.map((f: { id: number }) => f.id)).toEqual([2]);
    expect((await post('finance', 'finance.flags_list', { status: 'dismissed' })).json.result.marathonFlags.map((f: { id: number }) => f.id)).toEqual([1]);
    expect((await post('finance', 'finance.flags_list', { status: 'confirmed' })).json.result.marathonFlags).toEqual([]);
    expect((await post('support', 'finance.flags_list', {})).status).toBe(403);
  });

  it('confirming records who and when; the flag leaves the open list; nobody is banned or paid', async () => {
    const r = await post('finance', 'finance.marathon_flag_review', { id: 1, status: 'confirmed' }, 'looked at the cohort: referral ring');
    expect([r.status, r.json]).toEqual([200, { status: 'done', action: 'finance.marathon_flag_review', result: { id: 1, status: 'confirmed' } }]);
    expect(await states()).toEqual([{ o: 201, status: 'confirmed', by: STAFF_IDS.finance, at: true }, { o: 202, status: 'open', by: null, at: false }]);
    expect(await env.admin`select 1 from core.users where banned_at is not null`).toHaveLength(0);
    const audit = await env.admin`select actor_id::int as a, target_kind, target_id from core.audit_log where action = 'admin.finance.marathon_flag_review'`;
    expect(audit).toEqual([{ a: STAFF_IDS.finance, target_kind: 'marathon_flag', target_id: '1' }]);
  });

  it('a flag is decided once: a second review, an unknown id and a bad status change nothing', async () => {
    await post('owner', 'finance.marathon_flag_review', { id: 2, status: 'dismissed' }, 'a legitimate class of friends');
    const again = await post('finance', 'finance.marathon_flag_review', { id: 2, status: 'confirmed' }, 'changing my mind later');
    expect([again.status, again.json.error]).toEqual([404, 'NOT_FOUND']);
    const missing = await post('finance', 'finance.marathon_flag_review', { id: 999, status: 'confirmed' }, 'there is no such flag');
    expect([missing.status, missing.json.error]).toEqual([404, 'NOT_FOUND']);
    for (const input of [{ id: 1, status: 'open' }, { id: 1, status: 'banned' }, { id: 0, status: 'confirmed' }, { id: 1 }, { status: 'confirmed' }, { id: 1, status: 'confirmed', extra: 1 }]) {
      const r = await post('finance', 'finance.marathon_flag_review', input, 'a bad request for the test');
      expect([r.status, r.json.error], JSON.stringify(input)).toEqual([400, 'INVALID_BODY']);
    }
    expect((await states()).map((s) => s.status)).toEqual(['open', 'dismissed']);
  });

  it('needs a reason, and only owner and finance may review', async () => {
    const noReason = await post('finance', 'finance.marathon_flag_review', { id: 1, status: 'confirmed' });
    expect(noReason.status).toBe(400);
    for (const role of ['moderator', 'support', 'viewer'] as const) {
      const r = await post(role, 'finance.marathon_flag_review', { id: 1, status: 'confirmed' }, 'not allowed for this role');
      expect(r.status, role).toBe(403);
    }
    expect((await states()).every((s) => s.status === 'open')).toBe(true);
  });
});
