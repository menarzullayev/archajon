// The daily marathon (ARCHA.28 #4): core.close_marathons() run by the worker's schedule `core.close_marathons`, paid by payRewards through the ledger.
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { MARATHON_PRIZES } from '@archajon/shared';
import { httpLedgerCredit, payRewards } from '../src/rewards.js';
import { HANDLERS, type HandlerCtx } from '../src/scheduler.js';
import { HMAC_KEY, mediaDir, quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const coreSql = quiet(inject('coreUrl'), 12);
const jobs = quiet(inject('jobsUrl'), 3);
const ledger = quiet(inject('ledgerUrl'), 12);
const port = realPort({ core: inject('coreUrl'), ledger: inject('ledgerUrl') }, jobs);
afterAll(async () => { await port.close(); await admin.end(); await coreSql.end(); await jobs.end(); await ledger.end(); });

const ledgerApp = createLedgerApp({ sql: ledger, hmacKey: HMAC_KEY, telegram: {} as never });
const toLedger = (async (url: string | URL | Request, init?: RequestInit) => ledgerApp.request(new URL(String(url)).pathname, init)) as typeof fetch;
const ctx = (over: Partial<HandlerCtx> = {}): HandlerCtx & { logs: string[] } => { const logs: string[] = []; return { port, sql: jobs, mediaDir: mediaDir(), log: (m) => logs.push(m), logs, ...over }; };

/** A cohort in a time zone nobody else uses; `days` = how many local days back the guesses were made. */
const localDay = async (tz: string, back = 1) => (await admin<{ d: string }[]>`select ((now() at time zone ${tz})::date - ${back}::int)::text as d`)[0]!.d;
const at = async (tz: string, day: string, time: string) => (await admin<{ t: Date }[]>`select ((${day}::date + ${time}::time)::timestamp at time zone ${tz}) as t`)[0]!.t;
async function owner(tz: string, treeAgeDays: number) {
  const id = uid();
  await admin`insert into core.users(id, first_name, timezone) values (${id}, ${'O' + id}, ${tz})`;
  const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic, created_at) values (${id}, 't', 'friends', now() - ${treeAgeDays} * interval '1 day') returning id`;
  return { id, tree: t!.id };
}
const guesser = async (tz = 'Asia/Tashkent') => { const id = uid(); await admin`insert into core.users(id, first_name, timezone) values (${id}, ${'G' + id}, ${tz})`; return id; };
const guess = (tree: string, by: number, when: Date, deleted = false) =>
  admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at, deleted_at) values (${tree}, ${by}, 'x', 5, '[]', ${when}, ${deleted ? new Date() : null})`;
const closeFor = async (tz: string) => (await coreSql<{ o_marathon_id: string; o_day: string; o_timezone: string; o_winners: number }[]>`select * from core.close_marathons()`).filter((r) => r.o_timezone === tz);
const results = (m: string | number) => admin<{ user_id: string; rank: number; score: number; reward_points: number; paid_at: Date | null }[]>`select * from core.marathon_results where marathon_id = ${m} order by rank`;

describe('closing the marathon (SQL function through the worker role)', () => {
  it('scores other users\' guesses on the local day, ranks by score then older tree, and pays 50 / 30 / 30', async () => {
    const tz = 'Pacific/Kiritimati';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const [a, b, c] = [await owner(tz, 30), await owner(tz, 20), await owner(tz, 10)];
    const g = [await guesser(), await guesser(), await guesser(), await guesser()];
    for (const x of g.slice(0, 3)) await guess(a.tree, x, noon);          // A: 3 ...
    await guess(a.tree, g[3]!, await at(tz, day, '00:00'));                 // ... + midnight sharp (inside) = 4
    await guess(a.tree, await guesser(), await at(tz, await localDay(tz, 0), '00:00'));   // today's midnight: next day, outside
    for (const x of g.slice(0, 3)) await guess(b.tree, x, noon);          // B: 3
    await guess(c.tree, g[0]!, noon); await guess(c.tree, g[1]!, noon);   // C: 2 ...
    await guess(c.tree, c.id, noon);                                        // ... the owner's own guess does not count
    await guess(c.tree, g[2]!, noon, true);                                 // ... nor a deleted one
    const closed = await closeFor(tz);
    expect(closed).toHaveLength(1);
    expect(closed[0]!.o_winners).toBe(3);
    const rs = await results(closed[0]!.o_marathon_id);
    expect(rs.map((r) => [Number(r.user_id), r.score, r.reward_points])).toEqual([[a.id, 4, 50], [b.id, 3, 30], [c.id, 2, 30]]);
    expect((await admin`select status from core.marathons where id = ${closed[0]!.o_marathon_id}`)[0]!.status).toBe('closed');
  });

  it('an equal score is decided by the older tree; a deleted guess does not count', async () => {
    const tz = 'Pacific/Apia';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const young = await owner(tz, 1); const old = await owner(tz, 100);
    const [g1, g2] = [await guesser(), await guesser()];
    await guess(young.tree, g1, noon); await guess(young.tree, g2, noon);
    await guess(old.tree, g1, noon); await guess(old.tree, g2, noon);
    await guess(old.tree, await guesser(), noon, true);
    const closed = await closeFor(tz);
    const rs = await results(closed[0]!.o_marathon_id);
    expect(rs.map((r) => [Number(r.user_id), r.rank, r.score])).toEqual([[old.id, 1, 2], [young.id, 2, 2]]);
  });

  it('the day is the OWNER\'s local day: the same instant is one day for an owner in the east and another for an owner in the west', async () => {
    const east = 'Pacific/Fakaofo'; const west = 'Pacific/Midway';   // UTC+13 and UTC-11: 24 h apart
    const o1 = await owner(east, 5); const o2 = await owner(west, 5); const g = await guesser();
    const dayE = await localDay(east); const instant = await at(east, dayE, '12:00');
    await guess(o1.tree, g, instant); await guess(o2.tree, g, instant);
    const dayW = (await admin<{ d: string }[]>`select ((${instant}::timestamptz at time zone ${west})::date)::text as d`)[0]!.d;
    expect(dayW).not.toBe(dayE);
    const scored = (day: string, tz: string) => admin<{ owner_id: string }[]>`select owner_id from core.marathon_scores(${day}::date, ${tz})`;
    expect((await scored(dayE, east)).map((r) => Number(r.owner_id)).filter((x) => x === o1.id)).toEqual([o1.id]);
    expect(await scored(dayE, west)).toEqual([]);                      // the west owner scored on ITS day, not on the east day
    expect((await scored(dayW, west)).map((r) => Number(r.owner_id)).filter((x) => x === o2.id)).toEqual([o2.id]);
    expect((await scored(dayW, east)).filter((r) => Number(r.owner_id) === o1.id)).toEqual([]);
  });

  it('a day that is not over is left open; nobody scored = no marathon row at all', async () => {
    const tz = 'Pacific/Chatham';
    const o = await owner(tz, 3); const g = await guesser();
    await guess(o.tree, g, new Date());                                      // now = today, not over
    expect(await closeFor(tz)).toEqual([]);
    await admin`insert into core.marathons(day, timezone) values (${await localDay(tz, 0)}, ${tz})`;
    expect(await closeFor(tz)).toEqual([]);
    expect((await admin`select status from core.marathons where timezone = ${tz}`).map((r) => r.status)).toEqual(['open']);
    expect((await admin`select count(*)::int as n from core.marathons where timezone = 'Pacific/Tongatapu'`)[0]!.n).toBe(0);
  });

  it('a user who deleted their account or a deleted tree earns nothing; a closed marathon is never recomputed', async () => {
    const tz = 'Pacific/Niue';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const live = await owner(tz, 5); const gone = await owner(tz, 6); const treeGone = await owner(tz, 7); const g = await guesser();
    for (const o of [live, gone, treeGone]) await guess(o.tree, g, noon);
    await admin`update core.users set deleted_at = now() where id = ${gone.id}`;
    await admin`update core.trees set deleted_at = now() where id = ${treeGone.tree}`;
    const closed = await closeFor(tz);
    expect((await results(closed[0]!.o_marathon_id)).map((r) => Number(r.user_id))).toEqual([live.id]);
    await guess(live.tree, await guesser(), noon);                         // a late guess after closing
    expect(await closeFor(tz)).toEqual([]);
    expect((await results(closed[0]!.o_marathon_id))[0]!.score).toBe(1);
  });

  it('only the top 100 are stored: 105 owners with one guess each -> 100 rows, prizes 50 + 2x30 + 7x15 + 90x5', async () => {
    const tz = 'Pacific/Pitcairn';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const owners: Awaited<ReturnType<typeof owner>>[] = [];
    for (let i = 0; i < 105; i++) owners.push(await owner(tz, 1000 - i));    // owner 0 has the oldest tree
    const g = await guesser();
    for (const o of owners) await guess(o.tree, g, noon);
    const closed = await closeFor(tz);
    expect(closed[0]!.o_winners).toBe(100);
    const rs = await results(closed[0]!.o_marathon_id);
    expect(rs).toHaveLength(100);
    expect(rs.reduce((s, r) => s + r.reward_points, 0)).toBe(50 + 2 * 30 + 7 * 15 + 90 * 5);
    expect(Number(rs[0]!.user_id)).toBe(owners[0]!.id);
    expect(rs.map((r) => r.rank)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(Math.max(...rs.map((r) => r.reward_points))).toBeLessThanOrEqual(50);
    expect(rs.some((r) => Number(r.user_id) === owners[104]!.id)).toBe(false);
  });
});

describe('closer arguments', () => {
  it('a look-back outside 1..30 days is refused (AJ021), so a typo cannot scan the whole history', async () => {
    for (const n of [0, -1, 31, 1000]) await expect(coreSql`select * from core.close_marathons(${n})`, String(n)).rejects.toMatchObject({ code: 'AJ021' });
    await expect(coreSql`select * from core.close_marathons(1)`).resolves.toBeDefined();
    await expect(coreSql`select * from core.close_marathons(30)`).resolves.toBeDefined();
  });
  it('a prize table of 100 ranks: steps 50 / 30 / 15 / 5, nothing outside', async () => {
    const r = await coreSql<{ rank: number; pts: number }[]>`select g as rank, core.marathon_reward(g) as pts from generate_series(0, 102) g`;
    const at = (n: number) => r.find((x) => x.rank === n)!.pts;
    expect([0, 1, 2, 3, 4, 10, 11, 100, 101, 102].map(at)).toEqual([0, 50, 30, 30, 15, 15, 5, 5, 0, 0]);
    expect([at(1), at(2), at(4), at(11)]).toEqual([MARATHON_PRIZES.first, MARATHON_PRIZES.top3, MARATHON_PRIZES.top10, MARATHON_PRIZES.top100]);   // the SQL table and the shared constant the bot shows are one
  });
});

describe('race: two or more workers closing the same marathon', () => {
  it('12 parallel closers: the marathon is closed once, results exist once, exactly one caller reports it', async () => {
    const tz = 'Pacific/Kosrae';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const os = []; for (let i = 0; i < 6; i++) os.push(await owner(tz, 10 + i));
    const gs = [await guesser(), await guesser()];
    for (const [i, o] of os.entries()) for (const x of gs.slice(0, i % 2 + 1)) await guess(o.tree, x, noon);
    const all = await Promise.all(Array.from({ length: 12 }, () => closeFor(tz)));
    const reported = all.flat();
    expect(reported).toHaveLength(1);
    expect(reported[0]!.o_winners).toBe(6);
    const rs = await results(reported[0]!.o_marathon_id);
    expect(rs).toHaveLength(6);
    expect(new Set(rs.map((r) => r.rank)).size).toBe(6);
    expect((await admin`select count(*)::int as n from core.marathons where timezone = ${tz}`)[0]!.n).toBe(1);
  });
});

describe('the worker schedule core.close_marathons', () => {
  it('runs the SQL function on the core role, logs each closed marathon (counts only) and is idempotent', async () => {
    const tz = 'Pacific/Wallis';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const o = await owner(tz, 4); await guess(o.tree, await guesser(), noon);
    const h = HANDLERS['core.close_marathons']!;
    const c = ctx();
    expect(await ('run' in h ? h.run(c) : undefined)).toBeGreaterThanOrEqual(1);
    expect(c.logs.some((l) => l.includes(day) && l.includes(tz) && l.includes('1 prize'))).toBe(true);
    expect(c.logs.join()).not.toContain(String(o.id));            // no user id in the log
    const c2 = ctx();
    await ('run' in h ? h.run(c2) : undefined);
    expect(c2.logs.some((l) => l.includes(tz))).toBe(false);
  });
});

describe('closing -> paying: payRewards through the REAL ledger', () => {
  it('pays every prize once with the daily_marathon reason, marks it paid and turns the marathon "paid"', async () => {
    const tz = 'Pacific/Palau';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const os = [await owner(tz, 9), await owner(tz, 8), await owner(tz, 7)];
    const gs = [await guesser(), await guesser(), await guesser()];
    for (const [i, o] of os.entries()) for (const x of gs.slice(0, 3 - i)) await guess(o.tree, x, noon);   // 3, 2, 1 guesses
    const [m] = await closeFor(tz);
    const credit = httpLedgerCredit('http://ledger.test', HMAC_KEY, toLedger);
    const r = await payRewards(ctx({ credit }), 1000);
    expect(r.failed).toBe(0);
    expect(r.paid).toBeGreaterThanOrEqual(3);
    for (const [o, want] of [[os[0]!, 50], [os[1]!, 30], [os[2]!, 30]] as const) {
      expect(Number((await ledger`select balance from ledger.accounts where user_id = ${o.id}`)[0]!.balance), `user ${o.id}`).toBe(want);
      expect((await ledger`select reason, ref from ledger.entries where user_id = ${o.id}`)[0]).toMatchObject({ reason: 'daily_marathon', ref: String(m!.o_marathon_id) });
    }
    expect((await admin`select status from core.marathons where id = ${m!.o_marathon_id}`)[0]!.status).toBe('paid');
    // paying again changes nothing: nothing is owed and the ledger entry key makes a repeat harmless anyway
    expect((await payRewards(ctx({ credit }), 1000)).paid).toBe(0);
    expect(Number((await ledger`select balance from ledger.accounts where user_id = ${os[0]!.id}`)[0]!.balance)).toBe(50);
  });

  it('a prize the ledger refuses (daily earn limit 50) stays owed and is not marked paid; the others are still paid', async () => {
    const tz = 'Pacific/Majuro';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const winner = await owner(tz, 9); const second = await owner(tz, 8); const g = await guesser();
    await guess(winner.tree, g, noon); await guess(winner.tree, await guesser(), noon); await guess(second.tree, g, noon);
    const [m] = await closeFor(tz);
    await ledger`select * from ledger.apply_entry(${winner.id}, 20, 'daily_marathon', 'other-day', ${'limit-fill-' + winner.id})`;   // today's limit is already 20/50 used
    const r = await payRewards(ctx({ credit: httpLedgerCredit('http://ledger.test', HMAC_KEY, toLedger) }), 1000);
    expect(r.failed).toBeGreaterThanOrEqual(1);
    const left = await admin`select user_id, paid_at from core.marathon_results where marathon_id = ${m!.o_marathon_id} order by rank`;
    expect(left.map((x) => [Number(x.user_id), x.paid_at === null])).toEqual([[winner.id, true], [second.id, false]]);
    expect((await admin`select status from core.marathons where id = ${m!.o_marathon_id}`)[0]!.status).toBe('closed');
  });
});
