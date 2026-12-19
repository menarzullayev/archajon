// Gaps found by the matrix: catch-up after downtime, two workers paying the same prizes, a file sweep that cannot remove a file.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { sweepExpiredFiles } from '../src/files-sweep.js';
import { httpLedgerCredit, payRewards } from '../src/rewards.js';
import type { HandlerCtx, MaintenancePort } from '../src/scheduler.js';
import { HMAC_KEY, mediaDir, quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const coreSql = quiet(inject('coreUrl'), 6);
const jobs = quiet(inject('jobsUrl'), 3);
const ledger = quiet(inject('ledgerUrl'), 20);
const port = realPort({ core: inject('coreUrl'), ledger: inject('ledgerUrl') }, jobs);
afterAll(async () => { await port.close(); await admin.end(); await coreSql.end(); await jobs.end(); await ledger.end(); });
const ledgerApp = createLedgerApp({ sql: ledger, hmacKey: HMAC_KEY, telegram: {} as never });
const toLedger = (async (url: string | URL | Request, init?: RequestInit) => ledgerApp.request(new URL(String(url)).pathname, init)) as typeof fetch;

async function cohort(tz: string, daysBack: number, owners: number) {
  const day = (await admin<{ d: string }[]>`select ((now() at time zone ${tz})::date - ${daysBack}::int)::text as d`)[0]!.d;
  const at = (await admin<{ t: Date }[]>`select ((${day}::date + time '12:00')::timestamp at time zone ${tz}) as t`)[0]!.t;
  const g = uid(); await admin`insert into core.users(id, first_name) values (${g}, 'G')`;
  const ids: number[] = [];
  for (let i = 0; i < owners; i++) {
    const o = uid(); ids.push(o);
    await admin`insert into core.users(id, first_name, timezone) values (${o}, 'O', ${tz})`;
    const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic, created_at) values (${o}, 't', 'friends', now() - ${100 - i} * interval '1 day') returning id`;
    await admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values (${t!.id}, ${g}, 'x', 5, '[]', ${at})`;
  }
  return { day, ids };
}

describe('catching up after the worker was down', () => {
  it('a day that ended two days ago and was never closed is closed on the next run (look-back 3), but not one older than the look-back', async () => {
    const tz = 'Pacific/Gambier';
    const recent = await cohort(tz, 2, 2); const old = await cohort(tz, 6, 2);
    const closed = (await coreSql<{ o_day: string; o_timezone: string; o_winners: number }[]>`select o_day::text, o_timezone, o_winners from core.close_marathons()`).filter((r) => r.o_timezone === tz);
    expect(closed.map((r) => r.o_day)).toEqual([recent.day]);
    expect(closed[0]!.o_winners).toBe(2);
    expect((await admin`select count(*)::int as n from core.marathons where timezone = ${tz} and day = ${old.day}`)[0]!.n).toBe(0);
    // a longer look-back (an operator catching up by hand) still finds it
    const late = (await coreSql<{ o_day: string; o_timezone: string }[]>`select o_day::text, o_timezone from core.close_marathons(10)`).filter((r) => r.o_timezone === tz);
    expect(late.map((r) => r.o_day)).toEqual([old.day]);
  });
});

describe('two workers paying the same prizes at the same time', () => {
  it('every prize is credited exactly once and every one is marked paid', async () => {
    const tz = 'Pacific/Tarawa';
    const c = await cohort(tz, 1, 8);
    await coreSql`select * from core.close_marathons()`;
    const mk = (): HandlerCtx => ({ port, sql: jobs, mediaDir: '', log: () => {}, credit: httpLedgerCredit('http://ledger.test', HMAC_KEY, toLedger) });
    const rs = await Promise.all([payRewards(mk(), 1000), payRewards(mk(), 1000), payRewards(mk(), 1000), payRewards(mk(), 1000)]);
    expect(rs.every((r) => r.paid + r.failed === r.total)).toBe(true);   // (other tests leave unpayable prizes behind; only this cohort is checked below)
    const entries = await admin`select user_id, count(*)::int as n, sum(delta)::int as pts from ledger.entries where reason = 'daily_marathon' and user_id = any(${c.ids}) group by user_id`;
    expect(entries).toHaveLength(8);
    expect(entries.every((e) => e.n === 1)).toBe(true);
    expect(entries.reduce((s, e) => s + Number(e.pts), 0)).toBe(50 + 2 * 30 + 5 * 15);
    expect((await admin`select count(*)::int as n from core.marathon_results r join core.marathons m on m.id = r.marathon_id where m.timezone = ${tz} and r.paid_at is null`)[0]!.n).toBe(0);
  });
});

describe('file sweep when a file cannot be removed', () => {
  it('the row is left unmarked (it comes back on the next pass) and the others are still handled', async () => {
    const dir = mediaDir(); mkdirSync(join(dir, 'out', 'a-directory-not-a-file'), { recursive: true });
    const marked: unknown[][] = []; const logs: string[] = [];
    const port2: MaintenancePort = { tx: (s, fn) => fn((q, p) => port2.query(s, q, p)), async query(_s, sql, params = []) {
      if (sql.includes('files_to_delete')) return [{ source: 'asset', id: 'a1', path: 'out/a-directory-not-a-file' }, { source: 'asset', id: 'a2', path: 'out/gone.mp4' }];
      if (sql.includes('mark_file_deleted')) marked.push(params);
      return [];
    } };
    expect(await sweepExpiredFiles({ port: port2, sql: undefined as never, mediaDir: dir, log: (m) => logs.push(m) })).toBe(1);
    expect(marked).toEqual([['asset', 'a2']]);
    expect(logs[0]).toContain('not removed');
  });
});
