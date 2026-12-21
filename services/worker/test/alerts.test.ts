// Owner alerts (ARCHA.28 #3, decision 2/16 of 2026-12-21): every failure becomes ONE incident per fingerprint; repeats update it, the
// bot sends it. Names only in the text, never the error message (it may hold data), never a token.
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { alertOwner, resolveOwnerAlert } from '../src/alerts.js';
import { createScheduler, type MaintenancePort } from '../src/scheduler.js';

const sql = postgres(inject('jobsUrl'), { max: 5, onnotice: () => {} });
// the incident store is read by the test superuser: the jobs role may write incidents (ops.incident_report) but not read the table
const admin = postgres(inject('adminUrl'), { max: 2, onnotice: () => {} });
afterAll(async () => { await sql.end(); await admin.end(); });
beforeEach(async () => {
  await admin`delete from ops.incidents where fingerprint like 'schedule:%' or fingerprint like 'test:%'`;
  await sql`update jobs.schedules set next_run_at = now() + interval '1 day', locked_by = null, locked_at = null, enabled = true, last_status = null, last_error = null`;
});

const incident = async (fp: string) => (await admin`select * from ops.incidents where fingerprint = ${fp}`)[0];
const failing = (message = 'boom'): MaintenancePort => ({ tx: async () => { throw new Error('no tx'); }, query: async (_s, statement) => { if (statement.includes('purge_soft_deleted') || statement.includes('ensure_audit_partitions')) throw new Error(message); return []; } });
const due = (...names: string[]) => sql`update jobs.schedules set next_run_at = now() - interval '1 minute' where name = any(${names})`;
const mk = (id: string, port: MaintenancePort, o: { ownerChatId?: number; now?: () => Date } = {}) =>
  createScheduler({ sql, port, workerId: id, log: () => {}, mediaDir: '', ...o });
const lastError = async (name: string) => (await sql`select last_status, last_error from jobs.schedules where name = ${name}`)[0]!;
const OWNER = { ownerChatId: 77 };

describe('alertOwner', () => {
  it('one incident per fingerprint: the first report opens it, a repeat only counts', async () => {
    await alertOwner({ sql, ...OWNER }, 'test:k', 'Birinchi', { severity: 'critical', service: 'ledger', detail: 'd1' });
    await alertOwner({ sql, ...OWNER }, 'test:k', 'Ikkinchi', { severity: 'critical', service: 'ledger', detail: 'd2' });
    const i = await incident('test:k');
    expect(i).toMatchObject({ severity: 'critical', state: 'open', event_count: 2, title: 'Ikkinchi', detail: 'd2', send_pending: true });
    expect((await admin`select count(*)::int as n from ops.incident_events where incident_id = ${i!['id'] as number}`)[0]!['n']).toBe(2);
  });
  it('cannot be recorded without the owner address or the incident store: it throws instead of vanishing', async () => {
    await expect(alertOwner({ sql }, 'test:a', 'x')).rejects.toThrow('OWNER_CHAT_ID not configured');
    await expect(alertOwner({ ownerChatId: 1 }, 'test:b', 'x')).rejects.toThrow('incident store not available');
  });
  it('the title is cut to 300 characters', async () => {
    await alertOwner({ sql, ...OWNER }, 'test:long', 'x'.repeat(5000));
    expect(String((await incident('test:long'))!['title']).length).toBe(300);
  });
  it('resolve: a problem the owner was never told about resolves silently; one the owner was told about is marked for "tuzaldi"', async () => {
    await alertOwner({ sql, ...OWNER }, 'test:quiet', 'Hali yuborilmagan');
    expect(await resolveOwnerAlert({ sql, ...OWNER }, 'test:quiet')).toBe(true);
    expect(await incident('test:quiet')).toMatchObject({ state: 'resolved', recovery_pending: false, send_pending: false });
    await alertOwner({ sql, ...OWNER }, 'test:told', 'Yuborilgan');
    await admin`update ops.incidents set last_sent_at = now(), send_pending = false where fingerprint = 'test:told'`;
    await resolveOwnerAlert({ sql, ...OWNER }, 'test:told');
    expect(await incident('test:told')).toMatchObject({ state: 'resolved', recovery_pending: true });
  });
});

describe('schedule failures are incidents', () => {
  it('a failing schedule opens one incident named by the schedule; the error text stays in jobs.schedules only', async () => {
    await due('core.purge_soft_deleted');
    const r = await mk('al-w1', failing('user 123456 not found: secret detail'), OWNER).tick();
    expect(r.failed).toEqual(['core.purge_soft_deleted']);
    const i = await incident('schedule:core.purge_soft_deleted');
    expect(i).toMatchObject({ severity: 'degraded', service: 'schedule', state: 'open', send_pending: true });
    expect(String(i!['title'])).toBe('Rejali ish bajarilmadi: core.purge_soft_deleted');
    expect(`${i!['title']} ${i!['detail']}`).not.toMatch(/secret|123456|not found/);
    expect(await lastError('core.purge_soft_deleted')).toMatchObject({ last_status: 'failed', last_error: 'user 123456 not found: secret detail' });
  });

  it('the same schedule failing again updates its incident; a different schedule gets its own', async () => {
    let clock = new Date('2031-01-01T00:00:00Z');
    const s = mk('al-w2', failing(), { ...OWNER, now: () => clock });
    await due('core.purge_soft_deleted'); await s.tick();
    await due('core.purge_soft_deleted'); clock = new Date(clock.getTime() + 600_000); await s.tick();
    expect(await incident('schedule:core.purge_soft_deleted')).toMatchObject({ event_count: 2 });
    await due('core.ensure_audit_partitions'); await s.tick();
    expect(await incident('schedule:core.ensure_audit_partitions')).toMatchObject({ event_count: 1 });
  });

  it('a schedule that works again resolves its incident ("tuzaldi" only if the owner was told)', async () => {
    await due('core.purge_soft_deleted');
    await mk('al-w9', failing(), OWNER).tick();
    await admin`update ops.incidents set last_sent_at = now(), send_pending = false where fingerprint = 'schedule:core.purge_soft_deleted'`;
    await due('core.purge_soft_deleted');
    await mk('al-w10', { tx: async () => { throw new Error('x'); }, query: async () => [] }, OWNER).tick();
    expect(await incident('schedule:core.purge_soft_deleted')).toMatchObject({ state: 'resolved', recovery_pending: true });
  });

  it('a healthy schedule sends nothing', async () => {
    await due('core.purge_expired');
    const r = await mk('al-w3', failing(), OWNER).tick();
    expect([r.ran, r.failed]).toEqual([['core.purge_expired'], []]);
    expect(await incident('schedule:core.purge_expired')).toBeUndefined();
  });

  it('no owner address configured: the failure is NOT silent, last_error says the alert was not recorded', async () => {
    await due('core.purge_soft_deleted');
    await mk('al-w4', failing('real reason')).tick();
    const e = await lastError('core.purge_soft_deleted');
    expect(e.last_status).toBe('failed');
    expect(String(e.last_error)).toContain('real reason');
    expect(String(e.last_error)).toContain('OWNER_CHAT_ID not configured');
  });

  it('a schedule without a handler also opens an incident', async () => {
    await sql`insert into jobs.schedules(name, cron, next_run_at) values ('test.no_handler_alert', '0 0 * * *', now() - interval '1 minute') on conflict (name) do update set next_run_at = now() - interval '1 minute', enabled = true`;
    try {
      const r = await mk('al-w7', failing(), OWNER).tick();
      expect(r.failed).toEqual(['test.no_handler_alert']);
      expect(await incident('schedule:test.no_handler_alert')).toMatchObject({ state: 'open' });
    } finally { await sql`delete from jobs.schedules where name = 'test.no_handler_alert'`; await admin`delete from ops.incidents where fingerprint = 'schedule:test.no_handler_alert'`; }
  });
});
