// W2 (ARCHA.41/42/45): core.notify_opened_letters() run by the worker every minute queues ONE silent-capable push per owner when the wishes box has opened.
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { HANDLERS, type HandlerCtx } from '../src/scheduler.js';
import { mediaDir, quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const coreSql = quiet(inject('coreUrl'), 12);
const jobs = quiet(inject('jobsUrl'), 3);
const port = realPort({ core: inject('coreUrl') }, jobs);
afterAll(async () => { await port.close(); await admin.end(); await coreSql.end(); await jobs.end(); });

type Row = { o_user_id: string; o_count: number; o_queued: boolean };
const run = async (limit?: number) => (await (limit !== undefined ? coreSql<Row[]>`select * from core.notify_opened_letters(interval '48 hours', ${limit})` : coreSql<Row[]>`select * from core.notify_opened_letters()`));
const mine = (rows: Row[], id: number) => rows.find((r) => Number(r.o_user_id) === id);

let author = 0;
async function owner(o: { tz?: string; lang?: string } = {}) {
  const id = uid();
  await admin`insert into core.users(id, first_name, timezone, language_code) values (${id}, ${'O' + id}, ${o.tz ?? 'Asia/Tashkent'}, ${o.lang ?? 'uz'})`;
  const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${id}, 't', 'friends') returning id`;
  if (!author) { author = uid(); await admin`insert into core.users(id, first_name) values (${author}, 'author')`; }
  return { id, tree: t!.id };
}
const wish = async (tree: string, opensAt: string) => (await admin<{ id: string }[]>`insert into core.letters(tree_id, author_id, body, opens_at) values (${tree}, ${author}, 'Yangi yil muborak', ${opensAt}::timestamptz) returning id`)[0]!.id;
const pushes = (id: number) => admin<{ kind: string; payload: { count: number; year: number; lang: string }; dedupe_key: string; transactional: boolean; send_after: Date; status: string }[]>`select kind, payload, dedupe_key, transactional, send_after, status from core.notifications where user_id = ${id} and kind = 'letters_opened'`;
const notified = async (letter: string) => (await admin`select open_notified_at from core.letters where id = ${letter}`)[0]!.open_notified_at as Date | null;
const ago = (s: string) => `now() - interval '${s}'`;
const when = async (expr: string) => (await admin<{ t: string }[]>`select (${admin.unsafe(expr)})::text as t`)[0]!.t;

describe('wish-opening push', () => {
  it('one push per owner with the number of opened wishes, in the owner language; the second run does nothing', async () => {
    const o = await owner({ lang: 'ru' });
    const l1 = await wish(o.tree, await when(ago('1 minute'))), l2 = await wish(o.tree, await when(ago('2 minutes'))), l3 = await wish(o.tree, await when(ago('3 minutes')));
    const r1 = await run();
    expect(mine(r1, o.id)).toMatchObject({ o_count: 3, o_queued: true });
    const p = await pushes(o.id);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: 'letters_opened', transactional: true, status: 'pending', payload: { count: 3, lang: 'ru' } });
    expect(p[0]!.dedupe_key).toBe(`letters_opened:${p[0]!.payload.year}`);
    for (const l of [l1, l2, l3]) expect(await notified(l)).not.toBeNull();
    expect(mine(await run(), o.id)).toBeUndefined();
    expect(await pushes(o.id)).toHaveLength(1);
  });

  it('a wish that is still closed is left alone; it gets its push when it opens', async () => {
    const o = await owner();
    const l = await wish(o.tree, await when("now() + interval '1 hour'"));
    expect(mine(await run(), o.id)).toBeUndefined();
    expect(await notified(l)).toBeNull();
    await admin`update core.letters set opens_at = now() - interval '1 second' where id = ${l}`;
    expect(mine(await run(), o.id)).toMatchObject({ o_count: 1, o_queued: true });
  });

  it('the year is the year of the owner LOCAL opening (ARCHA.45), and one push per owner and year even if more wishes open later', async () => {
    const o = await owner({ tz: 'Pacific/Kiritimati' });   // UTC+14: local year can differ from the UTC year
    await wish(o.tree, await when(ago('1 minute')));
    await run();
    const [p] = await pushes(o.id);
    const local = (await admin<{ y: number }[]>`select extract(year from (now() - interval '1 minute') at time zone 'Pacific/Kiritimati')::int as y`)[0]!.y;
    expect(p!.payload.year).toBe(local);
    const late = await wish(o.tree, await when(ago('10 seconds')));
    expect(mine(await run(), o.id)).toMatchObject({ o_queued: false });   // same year: the ledger of pushes refuses a second one
    expect(await pushes(o.id)).toHaveLength(1);
    expect(await notified(late)).not.toBeNull();
  });

  it('bypasses quiet hours and the daily limit (ARCHA.42; 50 a day since 0111): it is due within the 30 s jitter', async () => {
    const o = await owner({ tz: 'Asia/Tashkent' });
    await admin`insert into core.user_settings(user_id, quiet_enabled, quiet_start, quiet_end) values (${o.id}, true, '00:00', '23:59')`;   // practically always quiet
    for (let i = 0; i < 50; i++) await admin`insert into core.notifications(user_id, kind, dedupe_key) values (${o.id}, 'gift_received', ${'q-' + i + '-' + o.id})`;   // a full day (friend answers would not count)
    await wish(o.tree, await when(ago('1 minute')));
    await run();
    const [p] = await pushes(o.id);
    const secs = (p!.send_after.getTime() - Date.now()) / 1000;
    expect(secs).toBeGreaterThan(-5); expect(secs).toBeLessThanOrEqual(31);
  });

  it('nobody who pressed /stop, was banned or erased gets a push, and their wishes are still marked as handled', async () => {
    const stopped = await owner(); const banned = await owner(); const gone = await owner();
    await admin`insert into core.user_settings(user_id, notify_all) values (${stopped.id}, false)`;
    await admin`update core.users set banned_at = now() where id = ${banned.id}`;
    await admin`update core.users set deleted_at = now() where id = ${gone.id}`;
    const ls = [] as string[];
    for (const x of [stopped, banned, gone]) ls.push(await wish(x.tree, await when(ago('1 minute'))));
    const r = await run();
    for (const x of [stopped, banned, gone]) { expect(mine(r, x.id)).toMatchObject({ o_queued: false }); expect(await pushes(x.id)).toHaveLength(0); }
    for (const l of ls) expect(await notified(l)).not.toBeNull();
  });

  it('grace window: a wish that opened more than 48 hours ago (worker was down) is marked without a push; early-unlocked wishes are not counted', async () => {
    const stale = await owner(); const unlocked = await owner(); const mixed = await owner();
    const ls = await wish(stale.tree, await when(ago('3 days')));
    const lu = await wish(unlocked.tree, await when(ago('1 minute')));
    await admin`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (${lu}, ${unlocked.id}, ${'unlock-ref-' + lu})`;
    await wish(mixed.tree, await when(ago('1 minute'))); const lm = await wish(mixed.tree, await when(ago('1 minute')));
    await admin`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (${lm}, ${mixed.id}, ${'unlock-ref-' + lm})`;
    const r = await run();
    expect(mine(r, stale.id)).toMatchObject({ o_count: 0, o_queued: false });
    expect(mine(r, unlocked.id)).toMatchObject({ o_count: 0, o_queued: false });
    expect(mine(r, mixed.id)).toMatchObject({ o_count: 1, o_queued: true });
    expect(await pushes(stale.id)).toHaveLength(0); expect(await pushes(unlocked.id)).toHaveLength(0);
    expect(await notified(ls)).not.toBeNull(); expect(await notified(lu)).not.toBeNull();
  });

  it('two workers at once queue exactly one push (skip locked + the unique dedupe key)', async () => {
    const o = await owner();
    for (let i = 0; i < 4; i++) await wish(o.tree, await when(ago('1 minute')));
    await Promise.all([run(), run(), run()]);
    expect(await pushes(o.id)).toHaveLength(1);
  });

  it('a bad limit is refused; the schedule handler logs counts only and returns how many pushes it queued', async () => {
    for (const n of [0, -1, 10001]) await expect(run(n), String(n)).rejects.toMatchObject({ code: 'AJ021' });
    const o = await owner();
    await wish(o.tree, await when(ago('1 minute')));
    const logs: string[] = [];
    const c: HandlerCtx = { port, sql: jobs, mediaDir: mediaDir(), log: (m) => logs.push(m) };
    const queued = await (HANDLERS['core.notify_opened_letters'] as { run: (c: HandlerCtx) => Promise<unknown> }).run(c);
    expect(Number(queued)).toBeGreaterThanOrEqual(1);
    expect(logs.join(' ')).toMatch(/wishes opened: \d+ owner\(s\), \d+ push\(es\) queued/);
    expect(logs.join(' ')).not.toContain(String(o.id));
    expect((await admin`select cron from jobs.schedules where name = 'core.notify_opened_letters'`)[0]!.cron).toBe('* * * * *');
  });
});
