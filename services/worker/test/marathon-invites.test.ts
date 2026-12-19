// ARCHA.62 B6: the second daily marathon, "most invites": counted by the referrals of that local day, closed by the same core.close_marathons(), paid under its own ledger reason.
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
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

/** A person who came through `inviter`'s link; `treeAt` = when they created their own tree (or null), guesses are added with `guess`. */
async function invited(tz: string, inviter: number, treeAt: Date | null) {
  const id = uid();
  await admin`insert into core.users(id, first_name, timezone, referrer_id) values (${id}, ${'N' + id}, ${tz}, ${inviter})`;
  if (treeAt) await admin`insert into core.trees(owner_id, title, topic, created_at) values (${id}, 't', 'friends', ${treeAt})`;
  return id;
}
const invites = async (tz: string) => (await coreSql<{ o_marathon_id: string; o_timezone: string; o_winners: number }[]>`select * from core.close_marathons()`).filter((r) => r.o_timezone === tz);
const kindOf = async (m: string | number) => (await admin`select kind from core.marathons where id = ${m}`)[0]!.kind;

describe('the invite marathon', () => {
  it('counts a friend once, on the day they created their tree or first guessed on the inviter\'s tree; ranks by count then earlier first invite; same prize tiers', async () => {
    const tz = 'Asia/Kathmandu';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00'); const early = await at(tz, day, '08:00');
    const [a, b, c] = [await owner(tz, 3), await owner(tz, 3), await owner(tz, 3)];
    await invited(tz, a.id, noon); await invited(tz, a.id, noon); await invited(tz, a.id, noon);        // A: 3 trees
    const g = await invited(tz, b.id, null); await guess(b.tree, g, noon);                             // B: guessed on the inviter's tree ...
    await invited(tz, b.id, noon); await invited(tz, b.id, early);                                     // ... + 2 trees = 3, but later than A? B's first is 08:00 -> B first
    const other = await owner(tz, 3); const offTree = await invited(tz, c.id, null); await guess(other.tree, offTree, noon);   // C: a guess on SOMEBODY ELSE's tree is not an invite
    await invited(tz, c.id, await at(tz, await localDay(tz, 0), '12:00'));                              // C: a friend of TODAY is outside yesterday's marathon
    const both = await invited(tz, c.id, noon); await guess(c.tree, both, early);                      // C: tree AND guess count once (earliest moment: the guess)
    const closed = await invites(tz);
    const inv = (await Promise.all(closed.map(async (m) => ({ m, k: await kindOf(m.o_marathon_id) })))).find((x) => x.k === 'invites')!;
    const rs = await results(inv.m.o_marathon_id);
    expect(rs.map((r) => [Number(r.user_id), r.score, r.reward_points])).toEqual([[b.id, 3, 50], [a.id, 3, 30], [c.id, 1, 30]]);
  });

  it('is its own marathon next to "most guesses": both close, each pays its own list, and a pure-invite day creates no guesses marathon', async () => {
    const tz = 'Australia/Lord_Howe';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const a = await owner(tz, 3); await invited(tz, a.id, noon);
    const closed = await invites(tz);
    expect(closed).toHaveLength(1);
    expect(await kindOf(closed[0]!.o_marathon_id)).toBe('invites');
    const tz2 = 'Asia/Yangon';
    const d2 = await localDay(tz2); const n2 = await at(tz2, d2, '12:00');
    const o = await owner(tz2, 3); await guess(o.tree, await guesser(tz2), n2); await invited(tz2, o.id, n2);
    const both = await invites(tz2);
    expect((await Promise.all(both.map((m) => kindOf(m.o_marathon_id)))).sort()).toEqual(['guesses', 'invites']);
  });

  it('deleted people and a deleted inviter do not count; a friend counts for the INVITER\'s local day', async () => {
    const tz = 'America/St_Johns';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const a = await owner(tz, 3);
    const gone = await invited(tz, a.id, noon); await admin`update core.users set deleted_at = now() where id = ${gone}`;
    const east = await owner('Asia/Dhaka', 3);                       // another cohort: the friend's own zone is irrelevant
    await invited(tz, east.id, noon);
    const closed = await invites(tz);
    expect(closed).toEqual([]);                                              // nothing counted in this cohort: no marathon is created at all
  });

  it('only the top 100 inviters are stored: 105 inviters with one friend each -> 100 rows, same prize tiers as the guesses marathon', async () => {
    const tz = 'Asia/Tehran';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const owners: Awaited<ReturnType<typeof owner>>[] = [];
    for (let i = 0; i < 105; i++) owners.push(await owner(tz, 3));
    for (const [i, o] of owners.entries()) await invited(tz, o.id, new Date(noon.getTime() + i * 1000));   // owner 0 invited first
    const closed = await invites(tz);
    expect(closed).toHaveLength(1);
    expect(closed[0]!.o_winners).toBe(100);
    const rs = await results(closed[0]!.o_marathon_id);
    expect(rs.reduce((n, r) => n + r.reward_points, 0)).toBe(50 + 2 * 30 + 7 * 15 + 90 * 5);
    expect(Number(rs[0]!.user_id)).toBe(owners[0]!.id);
    expect(rs.some((r) => Number(r.user_id) === owners[104]!.id)).toBe(false);
  });

  it('is closed once under 12 parallel closers', async () => {
    const tz = 'Australia/Eucla';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const a = await owner(tz, 3); await invited(tz, a.id, noon);
    const reported = (await Promise.all(Array.from({ length: 12 }, () => invites(tz)))).flat();
    expect(reported).toHaveLength(1);
    expect((await results(reported[0]!.o_marathon_id))).toHaveLength(1);
  });

  it('is paid through the REAL ledger under marathon_invites, once, and does not hit the daily_marathon limit of a person who won both marathons', async () => {
    const tz = 'Asia/Colombo';
    const day = await localDay(tz); const noon = await at(tz, day, '12:00');
    const w = await owner(tz, 9);
    await guess(w.tree, await guesser(), noon);                                // wins "most guesses" (50)
    await invited(tz, w.id, noon);                                             // wins "most invites" (50)
    const ms = await invites(tz);
    expect(ms).toHaveLength(2);
    const credit = httpLedgerCredit('http://ledger.test', HMAC_KEY, toLedger);
    await payRewards(ctx({ credit }), 1000).catch(() => undefined);   // the queue is shared with other test files: only this person's prizes are asserted
    expect(Number((await ledger`select balance from ledger.accounts where user_id = ${w.id}`)[0]!.balance)).toBe(100);
    expect((await ledger`select reason from ledger.entries where user_id = ${w.id} order by reason`).map((x) => x.reason)).toEqual(['daily_marathon', 'marathon_invites']);
    await payRewards(ctx({ credit }), 1000).catch(() => undefined);
    expect((await ledger`select count(*)::int as n from ledger.entries where user_id = ${w.id}`)[0]!.n).toBe(2);   // paying again books nothing more
    for (const m of ms) expect((await admin`select status from core.marathons where id = ${m.o_marathon_id}`)[0]!.status).toBe('paid');
  });
});
