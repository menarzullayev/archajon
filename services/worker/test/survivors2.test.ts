// Second round: rules the full mutation run showed were not protected.
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { telegramFiles } from '../src/media-scan.js';
import { reconcileTelegram } from '../src/reconcile-telegram.js';
import type { HandlerCtx, MaintenancePort } from '../src/scheduler.js';
import { mediaDir, quiet, uid } from './helpers.js';

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe('letter media download', () => {
  it('a Telegram outage while downloading the FILE (5xx) throws so a later tick retries; a 404 there means the file is gone', async () => {
    const f = (status: number) => (async (url: string) => (String(url).includes('/getFile') ? json({ ok: true, result: { file_path: 'a/b', file_size: 10 } }) : new Response('x', { status }))) as unknown as typeof fetch;
    await expect(telegramFiles('tok-123456', f(503)).download('fid')).rejects.toThrow('HTTP 503');
    expect(await telegramFiles('tok-123456', f(404)).download('fid')).toBeNull();
  });
});

describe('Stars reconciliation journal', () => {
  const run = async (fetchImpl: typeof fetch) => {
    const rec: unknown[][] = [];
    const port: MaintenancePort = { tx: (s, fn) => fn((q, p) => port.query(s, q, p)), async query(_s, sql, params = []) { if (sql.includes('record_reconciliation')) rec.push(params); return []; } };
    const c: HandlerCtx = { port, sql: undefined as never, mediaDir: mediaDir(), log: () => {}, botToken: 'SECRET-TOKEN-9999', ownerChatId: 5, fetch: fetchImpl };
    return { rec, c };
  };
  it('a list that could not be read to the end is never journaled as a clean day', async () => {
    // 50 full pages of transactions that are users\' non-payment items: the comparison itself finds nothing wrong
    const tx = Array.from({ length: 100 }, (_, i) => ({ id: `g${i}`, amount: 1, date: 1, source: { type: 'user', transaction_type: 'gift_purchase', user: { id: 1 } } }));
    const { rec, c } = await run((async () => json({ ok: true, result: { transactions: tx } })) as unknown as typeof fetch);
    await reconcileTelegram(c);
    expect(rec).toHaveLength(1);
    expect(rec[0]![1]).toBe(false);
    expect(JSON.parse(String(rec[0]![2])).complete).toBe(false);
  });
  it('a network failure becomes "telegram request failed": the token inside the URL is never in the message', async () => {
    const { c } = await run((async (url: string) => { throw new Error(`ECONNRESET ${url}`); }) as unknown as typeof fetch);
    const e = await reconcileTelegram(c).catch((x: Error) => x);
    expect((e as Error).message).toBe('telegram request failed');
  });
});

describe('closing a marathon that already exists (the race the first test could not see)', () => {
  const admin = quiet(inject('adminUrl'), 5);
  const core = quiet(inject('coreUrl'), 14);
  afterAll(async () => { await admin.end(); await core.end(); });
  it('12 closers racing for a marathon row that is already committed and open: it is closed once, nobody fails', async () => {
    const tz = 'Pacific/Norfolk';
    const day = (await admin<{ d: string }[]>`select ((now() at time zone ${tz})::date - 1)::text as d`)[0]!.d;
    const at = (await admin<{ t: Date }[]>`select ((${day}::date + time '12:00')::timestamp at time zone ${tz}) as t`)[0]!.t;
    const g = uid(); await admin`insert into core.users(id, first_name) values (${g}, 'G')`;
    for (let i = 0; i < 5; i++) {
      const o = uid(); await admin`insert into core.users(id, first_name, timezone) values (${o}, 'O', ${tz})`;
      const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${o}, 't', 'friends') returning id`;
      await admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers, created_at) values (${t!.id}, ${g}, 'x', 5, '[]', ${at})`;
    }
    const [m] = await admin<{ id: string }[]>`insert into core.marathons(day, timezone) values (${day}, ${tz}) returning id`;
    // a barrier: every closer waits on a shared advisory lock, and all of them start in the same instant when the holder lets go
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let held!: () => void; const holding = new Promise<void>((r) => { held = r; });
    const holder = admin.begin(async (t) => { await t`select pg_advisory_xact_lock(918273)`; held(); await gate; });
    await holding;
    const racers = Array.from({ length: 12 }, () => core.begin(async (t) => { await t`select pg_advisory_xact_lock_shared(918273)`; return t<{ o_timezone: string }[]>`select o_timezone from core.close_marathons()`; }));
    for (let i = 0; i < 100; i++) { if ((await admin`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`)[0]!.n >= 12) break; await new Promise((r) => setTimeout(r, 50)); }
    release(); await holder;
    const rs = await Promise.allSettled(racers);
    expect(rs.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
    const mine = rs.flatMap((r) => (r.status === 'fulfilled' ? (r.value as { o_timezone: string }[]) : [])).filter((r) => r.o_timezone === tz);
    expect(mine).toHaveLength(1);
    expect((await admin`select count(*)::int as n from core.marathon_results where marathon_id = ${m!.id}`)[0]!.n).toBe(5);
  });
});

import { scanLetterMedia } from '../src/media-scan.js';
import { JPEG } from './helpers.js';
describe('letter media kinds', () => {
  it('a JPEG picture is blocked as a voice message and as a video; nothing but Ogg passes as voice', async () => {
    const records: unknown[][] = [];
    const port: MaintenancePort = { tx: (s, fn) => fn((q, p) => port.query(s, q, p)), async query(_s, sql, params = []) {
      if (sql.includes('claim_pending_media')) return [{ id: 1, tg_file_id: 'a', kind: 'voice' }, { id: 2, tg_file_id: 'b', kind: 'video' }];
      if (sql.includes('record_media_scan')) records.push(params);
      return [];
    } };
    await scanLetterMedia({ port, files: { download: async () => JPEG }, log: () => {} });
    expect(records.map((r) => [r[0], r[1], r[2]])).toEqual([[1, 'blocked', 'image/jpeg'], [2, 'blocked', 'image/jpeg']]);
  });
});
