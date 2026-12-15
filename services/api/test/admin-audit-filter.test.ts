import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { STAFF_IDS, call, makeAdminEnv, reset, seedStaff, type AdminRoleName, type Env } from './helpers.ts';

// UI-GAPS 3.3: admin.audit takes optional actorId and action filters.
let env: Env; let tokens: Record<AdminRoleName, string>;
beforeAll(async () => { ({ env } = await makeAdminEnv()); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate core.audit_log, core.rate_limit_counters, core.admin_view_log, core.admin_pending, core.admin_users`;
  tokens = await seedStaff(env);
  await env.admin`insert into core.audit_log(actor_id, action, target_kind, target_id) values
    (${STAFF_IDS.owner}, 'admin.users.ban', 'user', '1'), (${STAFF_IDS.moderator}, 'admin.users.ban', 'user', '2'), (${STAFF_IDS.moderator}, 'admin.content.report_status', 'report', '3'), (${STAFF_IDS.moderator}, 'age.declared', 'user', '4')`;
});
const audit = (input: Record<string, unknown>) => call(env, 'POST', '/v1/admin/actions', { token: tokens.owner, body: { name: 'admin.audit', input } });
const rows = (r: { json: any }) => r.json.result.entries.map((e: { actorId: number; action: string }) => [e.actorId, e.action]);

describe('admin.audit filters', () => {
  it('without filters it lists admin entries only, newest first; the filters narrow it by actor and by exact action', async () => {
    expect((await audit({})).json.result.entries).toHaveLength(3);
    expect(rows(await audit({ actorId: STAFF_IDS.moderator }))).toEqual([[102, 'admin.content.report_status'], [102, 'admin.users.ban']]);
    expect(rows(await audit({ action: 'admin.users.ban' }))).toEqual([[102, 'admin.users.ban'], [101, 'admin.users.ban']]);
    expect(rows(await audit({ actorId: STAFF_IDS.owner, action: 'admin.users.ban' }))).toEqual([[101, 'admin.users.ban']]);
    expect(rows(await audit({ actorId: 999 }))).toEqual([]);
  });
  it('is never a way to read non-admin entries or to inject SQL; bad values are refused', async () => {
    for (const input of [{ action: 'age.declared' }, { action: "admin.x' or 1=1 --" }, { action: 'admin.%' }, { actorId: 0 }, { actorId: '1' }]) {
      const r = await audit(input);
      expect([r.status, r.json.error], JSON.stringify(input)).toEqual([400, 'INVALID_BODY']);
    }
  });
  it('only the owner may read the audit log', async () => {
    const r = await call(env, 'POST', '/v1/admin/actions', { token: tokens.finance, body: { name: 'admin.audit', input: {} } });
    expect(r.status).toBe(403);
  });
});
