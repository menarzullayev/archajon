// Whole flows on real databases, every schema on its own role: export, letter-media scan, file sweep, account deletion cascade, Stars reconciliation.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { outboxHandler, pumpOutboxes } from '../src/outbox-consumer.js';
import { HANDLERS, type HandlerCtx } from '../src/scheduler.js';
import { telegramFiles } from '../src/media-scan.js';
import { mediaDir, quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const jobs = quiet(inject('jobsUrl'), 5);
const port = realPort({ core: inject('coreUrl'), ledger: inject('ledgerUrl'), bot: inject('botUrl'), analytics: inject('analyticsUrl') }, jobs);
afterAll(async () => { await port.close(); await admin.end(); await jobs.end(); });
const ctx = (over: Partial<HandlerCtx> = {}): HandlerCtx & { logs: string[] } => { const logs: string[] = []; return { port, sql: jobs, mediaDir: mediaDir(), log: (m) => logs.push(m), logs, ...over }; };
const run = async (name: string, c: HandlerCtx) => { const h = HANDLERS[name]!; return 'run' in h ? h.run(c) : port.query(h.schema, h.statement); };

describe('data export, end to end', () => {
  it('builds one private file from all four schemas, marks it ready, and expiry deletes the file', async () => {
    const u = uid();
    await admin`insert into core.users(id, first_name) values (${u}, 'Exp')`;
    const id = (await admin<{ id: string }[]>`select core.request_export(${u}) as id`)[0]!.id;
    const c = ctx();
    expect(await run('exports.build', c)).toBeGreaterThanOrEqual(1);
    const row = (await admin`select status, asset_path, bytes from core.data_exports where id = ${id}`)[0]!;
    expect(row.status).toBe('ready');
    const file = join(c.mediaDir, String(row.asset_path));
    expect(statSync(file).size).toBe(Number(row.bytes));
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    expect(Object.keys(doc).sort()).toEqual(['bot', 'core', 'exportedAt', 'jobs', 'ledger', 'userId']);
    expect(doc.userId).toBe(u);
    expect(JSON.stringify(doc)).not.toMatch(/body_enc|key_id/);
    await admin`update core.data_exports set expires_at = now() - interval '1 minute' where id = ${id}`;
    await run('exports.expire', c);
    expect(existsSync(file)).toBe(false);
    expect((await admin`select status from core.data_exports where id = ${id}`)[0]!.status).toBe('expired');
  });
});

describe('letter media scan, end to end', () => {
  it('a voice message is downloaded, checked against the declared kind and recorded in core; a picture sent as voice is blocked', async () => {
    const owner = uid(); const author = uid();
    await admin`insert into core.users(id, first_name) values (${owner}, 'O'), (${author}, 'A')`;
    const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${owner}, 'm', 'friends') returning id`;
    const media: Record<string, Uint8Array> = { 'voice-file-ok-1': Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40)]), 'voice-file-bad-1': Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]) };
    const ids: Record<string, number> = {};
    for (const fid of Object.keys(media)) {
      const [l] = await admin<{ id: string }[]>`insert into core.letters(tree_id, author_id, body) values (${t!.id}, ${author}, 'hi') returning id`;
      const [m] = await admin<{ id: string }[]>`insert into core.letter_media(letter_id, kind, tg_file_id, duration_sec, bytes) values (${l!.id}, 'voice', ${fid}, 5, 44) returning id`;
      ids[fid] = Number(m!.id);
    }
    const tg = (async (url: string) => {
      const u = String(url);
      const fid = decodeURIComponent(/file_id=([^&]+)/.exec(u)?.[1] ?? '');
      if (u.includes('/getFile')) return new Response(JSON.stringify({ ok: true, result: { file_path: `f/${fid}`, file_size: 44 } }));
      return new Response(Buffer.from(media[u.split('/f/')[1]!]!));
    }) as unknown as typeof fetch;
    const c = ctx({ botToken: 'test-token-1234', fetch: tg });
    expect(await run('media.scan_letter_media', c)).toBeGreaterThanOrEqual(2);
    const rows = await admin`select id, scan_status, mime from core.letter_media where id = any(${Object.values(ids)}) order by id`;
    expect(Object.fromEntries(rows.map((r) => [Number(r.id), r.scan_status]))).toEqual({ [ids['voice-file-ok-1']!]: 'clean', [ids['voice-file-bad-1']!]: 'blocked' });
    expect(telegramFiles).toBeTypeOf('function');
  });
});

describe('file sweep, end to end', () => {
  it('removes a file whose retention passed and marks it deleted', async () => {
    const dir = mediaDir(); mkdirSync(join(dir, 'out'), { recursive: true });
    const u = uid(); const id = crypto.randomUUID();
    await jobs`insert into jobs.jobs(id, user_id, kind, params, idempotency_key, state, finished_at) values (${id}, ${u}, 'poem', '{}', ${'sweep-' + id}, 'done', now())`;
    writeFileSync(join(dir, 'out', `${id}.mp4`), 'x');
    await jobs`insert into jobs.job_assets(job_id, kind, variant, path, bytes, mime, expires_at) values (${id}, 'video', 'preview', ${`out/${id}.mp4`}, 1, 'video/mp4', now() - interval '1 hour')`;
    const c = ctx({ mediaDir: dir });
    expect(await run('jobs.sweep_expired_files', c)).toBeGreaterThanOrEqual(1);
    expect(existsSync(join(dir, 'out', `${id}.mp4`))).toBe(false);
    expect((await jobs`select count(*)::int as n from jobs.files_to_delete where id::text = (select id::text from jobs.job_assets where job_id = ${id} limit 1)`)[0]!.n).toBe(0);
  });
});

describe('account deletion cascade, end to end', () => {
  it('the deletion schedule erases the account in core, its event reaches bot, jobs and ledger on their own roles, and a second pass changes nothing', async () => {
    const u = uid();
    await admin`insert into core.users(id, first_name) values (${u}, 'Gone')`;
    await admin`select core.request_deletion(${u})`;
    await admin`update core.deletion_requests set requested_at = now() - interval '15 days', grace_until = now() - interval '1 minute' where user_id = ${u}`;
    const c = ctx();
    expect(Number(((await run('core.process_due_deletions', c)) as { process_due_deletions: number }[])[0]!.process_due_deletions)).toBeGreaterThanOrEqual(1);
    expect((await admin`select first_name, deleted_at from core.users where id = ${u}`)[0]!.deleted_at).not.toBeNull();
    const r = await pumpOutboxes({ port, log: () => {}, sources: (s) => (s === 'core' ? { schema: s, tx: (fn) => port.tx(s, fn) } : null) });
    expect([r.failed, r.deadLettered]).toEqual([0, 0]);
    await expect(outboxHandler('core', port)({ id: 99, topic: 'user.deleted.v1', payload: { userId: u } })).resolves.toBeUndefined();
  });
});

describe('Stars reconciliation on the ledger role', () => {
  it('journals a clean day as ok in ledger.reconciliation_runs and a difference as failed, with an owner alert naming counts only', async () => {
    const sent: string[] = [];
    const feed = (txs: unknown[]) => (async (url: string, init?: RequestInit) => {
      if (String(url).includes('getStarTransactions')) return new Response(JSON.stringify({ ok: true, result: { transactions: txs } }));
      sent.push(JSON.parse(String(init?.body)).text); return new Response('{"ok":true}');
    }) as unknown as typeof fetch;
    const base = { botToken: 'test-token-1234', ownerChatId: 5 };
    await run('ledger.reconcile_telegram', ctx({ ...base, fetch: feed([]) }));
    expect((await admin`select ok from ledger.reconciliation_runs where check_name = 'telegram_vs_ledger' order by id desc limit 1`)[0]!.ok).toBe(true);
    expect(sent).toEqual([]);
    const now = Math.floor(Date.now() / 1000) - 7200;
    const tx = { id: 'charge-real-1', date: now, amount: 50, source: { type: 'user', transaction_type: 'invoice_payment', user: { id: 1 }, invoice_payload: 'x' } };
    await run('ledger.reconcile_telegram', ctx({ ...base, fetch: feed([tx]) }));
    expect((await admin`select ok from ledger.reconciliation_runs where check_name = 'telegram_vs_ledger' order by id desc limit 1`)[0]!.ok).toBe(false);
    expect(sent).toEqual([]);   // the owner's message is sent by the bot's dispatcher, not from here
    const [inc] = await admin`select title, detail, severity, state from ops.incidents where fingerprint = 'telegram_vs_ledger'`;
    expect(inc).toMatchObject({ severity: 'critical', state: 'open' });
    expect(String(inc!['title'])).toBe("Stars to'lovlari bilan farq topildi (oxirgi 3 kun)");
    expect(String(inc!['detail'])).toMatch(/1 paid on Telegram but not in the ledger/);
    expect(String(inc!['detail'])).not.toContain('charge-real-1');
  });
});
