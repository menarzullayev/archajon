import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { nextRun } from '../src/cron.js';
import { HANDLERS, createScheduler, type MaintenancePort } from '../src/scheduler.js';

const sql = postgres(inject('jobsUrl'), { max: 10 });
afterAll(() => sql.end());

const calls: string[] = [];
const port = (failOn?: string): MaintenancePort => {
  const query: MaintenancePort['query'] = async (schema, statement) => { if (statement.includes('core.get_config')) return [{ v: false }];   // settings: rates refresh off, retention at defaults
    calls.push(`${schema}: ${statement}`); if (failOn && statement.includes(failOn)) throw new Error('boom'); return []; };
  // a transaction runs its statements through the same recorder (the leaderboard refresh sets its own limit inside one)
  return { query, tx: async (schema, fn) => fn((statement, params) => query(schema, statement, params)) };
};
const mk = (id: string, p = port()) => createScheduler({ sql, port: p, workerId: id, log: () => {}, mediaDir: '', botToken: 'test-token', ownerChatId: 1, credit: async () => ({ duplicate: false }), fetch: (async () => new Response(JSON.stringify({ ok: true, result: { transactions: [] } }), { status: 200 })) as unknown as typeof fetch });
const row = async (name: string) => (await sql`select * from jobs.schedules where name = ${name}`)[0]!;

beforeEach(async () => {
  calls.length = 0;
  await sql`update jobs.schedules set next_run_at = now() - interval '1 minute', locked_by = null, locked_at = null, enabled = true, run_count = 0, fail_count = 0, last_status = null, last_error = null`;
});

describe('schedules', () => {
  it('every schedule seeded by the migration has a handler (and the reverse)', async () => {
    const names = (await sql<{ name: string }[]>`select name from jobs.schedules`).map((r) => r.name).sort();
    expect(names).toEqual(Object.keys(HANDLERS).sort());
  });

  it('a tick runs every due schedule once, records success and moves next_run_at to the cron time', async () => {
    const r = await mk('w1').tick();
    expect(r.failed).toEqual([]);
    expect(r.ran.sort()).toEqual(Object.keys(HANDLERS).sort());
    const sqlHandlers = Object.values(HANDLERS).filter((h) => 'statement' in h);
    for (const h of sqlHandlers) expect(calls).toContain(`${(h as { schema: string }).schema}: ${(h as { statement: string }).statement}`);
    const s = await row('core.purge_expired');   // cron "30 3 * * *" UTC
    expect(s.last_status).toBe('ok');
    expect(s.run_count).toBe('1');
    expect(s.locked_by).toBeNull();
    expect(new Date(s.next_run_at as Date).toISOString()).toBe(nextRun('30 3 * * *', new Date()).toISOString());
    expect((await mk('w1').tick()).ran).toEqual([]);   // nothing is due any more
  });

  it('a failing handler is recorded, does not stop the others, and the schedule still gets a next time', async () => {
    const r = await mk('w2', port('purge_soft_deleted')).tick();
    expect(r.failed).toEqual(['core.purge_soft_deleted']);
    expect(r.ran).toHaveLength(Object.keys(HANDLERS).length - 1);
    const s = await row('core.purge_soft_deleted');
    expect(s.last_status).toBe('failed');
    expect(s.last_error).toBe('boom');
    expect(s.fail_count).toBe('1');
    expect(new Date(s.next_run_at as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it('a schedule without a handler or with a broken cron fails visibly and retries in an hour instead of looping', async () => {
    await sql`insert into jobs.schedules(name, cron, next_run_at) values ('custom.unknown', '0 0 * * *', now() - interval '1 minute') on conflict do nothing`;
    await sql`update jobs.schedules set cron = '61 * * * *' where name = 'bot.purge_expired'`;
    const r = await mk('w3').tick();
    expect(r.failed.sort()).toEqual(['bot.purge_expired', 'custom.unknown']);
    expect((await row('custom.unknown')).last_error).toContain('no handler');
    expect((await row('bot.purge_expired')).last_error).toContain('cron');
    const wait = new Date((await row('bot.purge_expired')).next_run_at as Date).getTime() - Date.now();
    expect(wait).toBeGreaterThan(59 * 60_000);
    expect(wait).toBeLessThanOrEqual(60 * 60_000);
    await sql`delete from jobs.schedules where name = 'custom.unknown'`;
    await sql`update jobs.schedules set cron = '50 3 * * *' where name = 'bot.purge_expired'`;
  });

  it('three workers ticking at the same time run each schedule exactly once', async () => {
    await Promise.all(['a', 'b', 'c'].map((w) => mk(w).tick()));
    expect(new Set(calls).size).toBe(calls.length);   // nothing ran twice
    expect(calls.length).toBeGreaterThanOrEqual(Object.values(HANDLERS).filter((h) => 'statement' in h).length);
  });

  it('a lease that was never finished is taken over after it expires', async () => {
    await sql`update jobs.schedules set locked_by = 'dead-worker', locked_at = now() - interval '2 hours' where name = 'ledger.purge_expired'`;
    const r = await mk('w4').tick();
    expect(r.ran).toContain('ledger.purge_expired');
  });
});
