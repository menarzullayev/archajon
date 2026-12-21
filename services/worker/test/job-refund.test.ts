// A job that ends failed gives the points back (ARCHA.28 #2) and tells the user and the owner (#3).
import { rmSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { createApp as createLedgerApp } from '../../ledger/src/app.js';
import { outboxHandler, pumpOutboxes } from '../src/outbox-consumer.js';
import { LedgerHttpError, httpLedgerRefund, type LedgerRefund } from '../src/rewards.js';
import { createRunner } from '../src/runner.js';
import type { MaintenancePort, Schema } from '../src/scheduler.js';
import { HMAC_KEY, config, fakePorts, getJob, mediaDir, quiet, realPort, uid } from './helpers.js';

const JOB = '11111111-2222-4333-8444-555555555555';
type Call = { schema: Schema; sql: string; params: unknown[] };
function fakePort(job: Record<string, unknown> | undefined) {
  const calls: Call[] = [];
  const port: MaintenancePort = {
    tx: (schema, fn) => fn((sql, params = []) => port.query(schema, sql, params)),
    async query(schema, sql, params = []) { calls.push({ schema, sql, params }); return sql.includes('from jobs.jobs') && job ? [job] : []; },
  };
  return { port, calls, notifications: () => calls.filter((c) => c.sql.includes('enqueue_notification')) };
}
// the owner's alert is recorded as an incident report: each report is one entry here (the 6-hour rule lives in the store, see incidents-sql.test.ts)
function bot() {
  const sent: { chat_id: number; text: string }[] = [];
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    if (strings.join('?').includes('ops.incident_report')) sent.push({ chat_id: 99, text: `${String(values[3])}\n${String(values[4])}` });
    return Promise.resolve([{ id: 1, ok: true }]);
  }) as never;
  return { sent, alert: { sql, ownerChatId: 99 } };
}
const failed = { id: 5, topic: 'job.finished.v1', payload: { jobId: JOB, userId: 7, ok: false } };

describe('failed job: refund, notification, owner alert', () => {
  it('refunds the spend key once, notifies the user with job_failed_refunded and alerts the owner with the kind only', async () => {
    const { port, notifications } = fakePort({ kind: 'ai_image', spend_key: `job:${JOB}` });
    const b = bot(); const asked: unknown[] = [];
    await outboxHandler('jobs', port, { refund: async (r) => { asked.push(r); return { credited: 6, duplicate: false }; }, alert: b.alert })(failed);
    expect(asked).toEqual([{ userId: 7, idempotencyKey: `job:${JOB}` }]);
    expect(notifications()).toHaveLength(1);
    expect(notifications()[0]!.params).toEqual([7, 'job_failed_refunded', JSON.stringify({ jobId: JOB, points: 6 }), `job:${JOB}`]);
    expect(notifications()[0]!.sql).toContain(', true)');   // transactional: not held by quiet hours
    expect(b.sent).toHaveLength(1);
    expect(b.sent[0]!.chat_id).toBe(99);
    expect(b.sent[0]!.text).toContain('ai_image');
    expect(b.sent[0]!.text).toContain('ballar qaytarildi');
    expect(b.sent[0]!.text).not.toMatch(/7|prompt|test-token/);   // no user id, no prompt, no token
  });

  it('a job that was never charged is not refunded: the user gets the plain "job finished" notice, the owner is told nothing was charged', async () => {
    const { port, notifications } = fakePort({ kind: 'poem', spend_key: null });
    const b = bot(); let refunds = 0;
    await outboxHandler('jobs', port, { refund: async () => { refunds++; return { credited: 0, duplicate: false }; }, alert: b.alert })(failed);
    expect(refunds).toBe(0);
    expect(notifications()[0]!.params.slice(0, 2)).toEqual([7, 'job_done']);
    expect(b.sent[0]!.text).toContain("to'lov olinmagan");
  });

  it('ARCHA.61: a card job sends no push of its own (the bot answers in the chat): success is silent, a failure still refunds and alerts the owner', async () => {
    const ok = fakePort({ kind: 'card_image', spend_key: null });
    await outboxHandler('jobs', ok.port, {})({ ...failed, payload: { jobId: JOB, userId: 7, ok: true } });
    expect(ok.notifications()).toHaveLength(0);
    const bad = fakePort({ kind: 'card_video', spend_key: `job:${JOB}` });
    const b = bot(); const asked: unknown[] = [];
    await outboxHandler('jobs', bad.port, { refund: async (r) => { asked.push(r); return { credited: 2, duplicate: false }; }, alert: b.alert })(failed);
    expect(asked).toEqual([{ userId: 7, idempotencyKey: `job:${JOB}` }]);
    expect(bad.notifications()).toHaveLength(0);
    expect(b.sent[0]!.text).toContain('card_video');
    const plain = fakePort({ kind: 'card_wish', spend_key: null });
    await outboxHandler('jobs', plain.port, { alert: bot().alert })(failed);
    expect(plain.notifications()).toHaveLength(0);
  });

  it('a successful job is not refunded and nobody is alerted', async () => {
    const { port, notifications } = fakePort({ kind: 'poem', spend_key: `job:${JOB}` });
    const b = bot(); let refunds = 0;
    await outboxHandler('jobs', port, { refund: async () => { refunds++; return { credited: 1, duplicate: false }; }, alert: b.alert })({ ...failed, payload: { jobId: JOB, userId: 7, ok: true } });
    expect([refunds, b.sent.length, notifications()[0]!.params[1]]).toEqual([0, 0, 'job_done']);
  });

  it('delivered twice: the ledger is asked with the same key both times (it answers duplicate), the notification key is the same', async () => {
    const { port, notifications } = fakePort({ kind: 'ai_video', spend_key: `job:${JOB}` });
    const b = bot(); const keys: string[] = [];
    const h = outboxHandler('jobs', port, { refund: async (r) => { keys.push(r.idempotencyKey); return { credited: keys.length === 1 ? 35 : 0, duplicate: keys.length > 1 }; }, alert: b.alert });
    await h(failed); await h(failed);
    expect(keys).toEqual([`job:${JOB}`, `job:${JOB}`]);
    expect(new Set(notifications().map((n) => n.params[3]))).toEqual(new Set([`job:${JOB}`]));
    expect(b.sent).toHaveLength(2);   // both reports reach the store, which keeps one incident for the job kind
  });

  it('provider failure refunds exactly once: a ledger that credits only the first refund of a key, the same failure delivered twice and a retry after it, gives back 35 points once', async () => {
    const { port } = fakePort({ kind: 'ai_video', spend_key: `job:${JOB}` });
    const b = bot(); const credited = new Map<string, number>();
    const ledger: LedgerRefund = async (r) => { const first = !credited.has(r.idempotencyKey); if (first) credited.set(r.idempotencyKey, 35); return { credited: first ? 35 : 0, duplicate: !first }; };
    const h = outboxHandler('jobs', port, { refund: ledger, alert: b.alert });
    await h(failed); await h(failed); await h(failed);
    expect([...credited.values()].reduce((x, y) => x + y, 0)).toBe(35);
    expect(credited.size).toBe(1);
  });

  it('no ledger connection: a failed PAID job fails loudly (retried, then dead-lettered) and nobody is told it was refunded', async () => {
    const { port, notifications } = fakePort({ kind: 'ai_image', spend_key: `job:${JOB}` });
    await expect(outboxHandler('jobs', port, { alert: bot().alert })(failed)).rejects.toThrow('cannot be refunded');
    expect(notifications()).toHaveLength(0);
  });

  it('the ledger says "no such charge" (404): not retried forever; the user gets the plain notice and the owner learns the refund was impossible', async () => {
    const { port, notifications } = fakePort({ kind: 'ai_image', spend_key: `job:${JOB}` });
    const b = bot();
    await outboxHandler('jobs', port, { refund: async () => { throw new LedgerHttpError(404, 'ledger refused (HTTP 404 SPEND_NOT_FOUND)'); }, alert: b.alert })(failed);
    expect(notifications()[0]!.params[1]).toBe('job_done');
    expect(b.sent[0]!.text).toContain('qaytarish imkonsiz');
  });

  it('a ledger outage (5xx or network) throws, so the event is retried and nothing is announced yet', async () => {
    const { port, notifications } = fakePort({ kind: 'ai_image', spend_key: `job:${JOB}` });
    for (const err of [new LedgerHttpError(503, 'ledger refused (HTTP 503)'), new Error('fetch failed')]) {
      await expect(outboxHandler('jobs', port, { refund: async () => { throw err; }, alert: bot().alert })(failed)).rejects.toThrow();
    }
    expect(notifications()).toHaveLength(0);
  });

  it('owner address missing: the alert fails loudly (never silent), after the refund and the notification were done', async () => {
    const { port, notifications } = fakePort({ kind: 'ai_image', spend_key: `job:${JOB}` });
    await expect(outboxHandler('jobs', port, { refund: async () => ({ credited: 6, duplicate: false }) })(failed)).rejects.toThrow('OWNER_CHAT_ID not configured');
    expect(notifications()).toHaveLength(1);
  });

  it('the alert is keyed per job kind: two poems are two reports of one incident, a different kind is a different incident', async () => {
    const b = bot(); const refund: LedgerRefund = async () => ({ credited: 1, duplicate: false });
    for (const [kind, id] of [['poem', 'a'], ['poem', 'b'], ['ai_video', 'c']] as const) {
      const { port } = fakePort({ kind, spend_key: null });
      await outboxHandler('jobs', port, { refund, alert: b.alert })({ ...failed, payload: { jobId: `${id.repeat(8)}-2222-4333-8444-555555555555`, userId: 7, ok: false } });
    }
    expect(b.sent.map((m) => /poem|ai_video/.exec(m.text)![0])).toEqual(['poem', 'poem', 'ai_video']);
  });

  it('a job whose row is already gone (purged) is still announced to the user, without a refund', async () => {
    const { port, notifications } = fakePort(undefined);
    const b = bot();
    await outboxHandler('jobs', port, { refund: async () => { throw new Error('must not be called'); }, alert: b.alert })(failed);
    expect(notifications()[0]!.params[1]).toBe('job_done');
    expect(b.sent[0]!.text).toContain('unknown');
  });
});

describe('the signed refund client', () => {
  it('posts the key to /v1/spend/refund signed over `${timestamp}.${body}` and reads credited/duplicate', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ credited: 6, balance: 9, duplicate: false })); }) as unknown as typeof fetch;
    expect(await httpLedgerRefund('http://ledger:8031', HMAC_KEY, f, () => 1_800_000_000_000)({ userId: 7, idempotencyKey: 'job:abc12345' })).toEqual({ credited: 6, duplicate: false });
    expect(seen!.url).toBe('http://ledger:8031/v1/spend/refund');
    expect(JSON.parse(String(seen!.init.body))).toEqual({ userId: 7, idempotencyKey: 'job:abc12345' });
    const { createHmac } = await import('node:crypto');
    const h = seen!.init.headers as Record<string, string>;
    expect(h['x-internal-signature']).toBe(createHmac('sha256', HMAC_KEY).update(`1800000000.${seen!.init.body}`).digest('hex'));
  });
  it('an error answer carries the status and error code only, and a 404 is recognisable', async () => {
    const f = (async () => new Response(JSON.stringify({ error: 'SPEND_NOT_FOUND', secret: 'x' }), { status: 404 })) as unknown as typeof fetch;
    const e = await httpLedgerRefund('http://l', HMAC_KEY, f)({ userId: 1, idempotencyKey: 'job:abcdefgh' }).catch((x) => x);
    expect(e).toBeInstanceOf(LedgerHttpError);
    expect([e.status, e.message]).toEqual([404, 'ledger refused (HTTP 404 SPEND_NOT_FOUND)']);
  });
});

// ---- the whole path on real databases and the real ledger: spend -> enqueue -> failed job -> outbox -> refund -> notification ----
const admin = quiet(inject('adminUrl'), 5);
const jobs = quiet(inject('jobsUrl'), 10);
const core = quiet(inject('coreUrl'), 5);
const ledger = quiet(inject('ledgerUrl'), 12);
const port = realPort({ core: inject('coreUrl'), ledger: inject('ledgerUrl') }, jobs);
afterAll(async () => { await jobs`delete from jobs.jobs where state = 'queued'`; await port.close(); await admin.end(); await jobs.end(); await core.end(); await ledger.end(); });
const ledgerApp = createLedgerApp({ sql: ledger, hmacKey: HMAC_KEY, telegram: {} as never });
const toLedger = (async (url: string | URL | Request, init?: RequestInit) => ledgerApp.request(new URL(String(url)).pathname, init)) as typeof fetch;
const post = async (path: string, body: unknown) => { const raw = JSON.stringify(body); const { signedHeaders } = await import('./helpers.js'); return ledgerApp.request(path, { method: 'POST', headers: signedHeaders(raw), body: raw }); };
const balance = async (id: number) => Number((await admin`select balance from ledger.accounts where user_id = ${id}`)[0]?.balance ?? 0);
const notes = (id: number) => admin<{ kind: string; payload: Record<string, unknown>; dedupe_key: string }[]>`select kind, payload, dedupe_key from core.notifications where user_id = ${id} order by id`;

async function paidJob(maxAttempts = 1, params: unknown = { prompt: 'a fox' }, kind = 'ai_image', item = 'ai_image') {
  const u = uid(); const id = crypto.randomUUID();
  await admin`insert into core.users(id, first_name) values (${u}, 'P')`;
  await admin`select * from ledger.apply_entry(${u}, 50, 'signup_bonus', null, ${'seed-' + u})`;
  const spend = await post('/v1/spend', { userId: u, itemId: item, idempotencyKey: `job:${id}` });
  expect(spend.status).toBe(200);
  const charged = ((await spend.json()) as { charged: number }).charged;
  await core`select * from jobs.enqueue(${u}, ${kind}, ${core.json(params as never)}, ${'k-' + id}, ${'job:' + id}, ${id})`;
  await jobs`update jobs.jobs set max_attempts = ${maxAttempts} where id = ${id}`;
  return { u, id, charged };
}
async function failTheJob(id: string) {
  await jobs`delete from jobs.jobs where state = 'queued' and id <> ${id}`;
  const dir = mediaDir();
  try { await createRunner({ sql: jobs, ports: fakePorts({ fail: 'provider down' }).ports, config: config(dir, 'refund-w') }).runOnce(); } finally { rmSync(dir, { recursive: true, force: true }); }
  expect((await getJob(jobs, id)).state).toBe('failed');
}
const deliver = (deps: Parameters<typeof outboxHandler>[2]) => pumpOutboxes({ port, log: () => {}, deps, sources: (schema) => (schema === 'jobs' ? { schema, tx: (fn) => port.tx(schema, fn) } : null) });

describe('end to end with the real ledger', () => {
  it('a failed AI job gets its points back exactly once, the user is notified once, and a second delivery changes nothing', async () => {
    const { u, id, charged } = await paidJob();
    expect(charged).toBe(6);
    expect(await balance(u)).toBe(44);
    await failTheJob(id);
    const b = bot();
    const deps = { refund: httpLedgerRefund('http://ledger.test', HMAC_KEY, toLedger), alert: b.alert };
    // this test's own event only (the shared outbox may hold events of other tests)
    const mine = (await jobs`select id, topic, payload from jobs.outbox where payload->>'jobId' = ${id}`)[0]!;
    await outboxHandler('jobs', port, deps)({ id: Number(mine.id), topic: mine.topic as string, payload: mine.payload });
    expect(await balance(u)).toBe(50);
    expect(await notes(u)).toEqual([expect.objectContaining({ kind: 'job_failed_refunded', payload: expect.objectContaining({ jobId: id, points: 6 }), dedupe_key: `job:${id}` })]);
    expect((await admin`select refunded_at from ledger.spend_log where key = ${'job:' + id}`)[0]!.refunded_at).not.toBeNull();
    // the same event delivered again (at-least-once): same key, nothing changes
    const e = (await jobs`select id, topic, payload from jobs.outbox where payload->>'jobId' = ${id}`)[0]!;
    const h = outboxHandler('jobs', port, deps);
    await h({ id: Number(e.id), topic: e.topic as string, payload: e.payload });
    await h({ id: Number(e.id), topic: e.topic as string, payload: e.payload });
    expect(await balance(u)).toBe(50);
    expect((await notes(u))).toHaveLength(1);
    expect((await admin`select count(*)::int as n from ledger.entries where user_id = ${u} and reason = 'refund'`)[0]!.n).toBe(1);
    expect(b.sent).toHaveLength(3);   // each delivery reports; the incident store keeps one row for the job kind (incidents-sql.test.ts)
  });

  it('40 parallel deliveries of the same failed-job event refund once', async () => {
    const { u, id } = await paidJob(1, { prompt: 'x' }, 'ai_video', 'ai_video');
    expect(await balance(u)).toBe(15);
    await failTheJob(id);
    const e = (await jobs`select id, topic, payload from jobs.outbox where payload->>'jobId' = ${id}`)[0]!;
    const h = outboxHandler('jobs', port, { refund: httpLedgerRefund('http://ledger.test', HMAC_KEY, toLedger), alert: bot().alert });
    await Promise.all(Array.from({ length: 40 }, () => h({ id: Number(e.id), topic: e.topic as string, payload: e.payload })));
    expect(await balance(u)).toBe(50);
    expect((await admin`select count(*)::int as n from ledger.entries where user_id = ${u} and reason = 'refund'`)[0]!.n).toBe(1);
    expect(await notes(u)).toHaveLength(1);
  });

  it('a job that fails once and then succeeds is never refunded (retry is not a final failure)', async () => {
    const { u, id } = await paidJob(3);
    await jobs`delete from jobs.jobs where state = 'queued' and id <> ${id}`;
    const dir = mediaDir();
    try {
      await createRunner({ sql: jobs, ports: fakePorts({ fail: 'blip' }).ports, config: config(dir, 'refund-w2', { backoffBaseSeconds: 1 }) }).runOnce();
      expect((await getJob(jobs, id)).state).toBe('queued');
      await jobs`update jobs.jobs set run_after = now() where id = ${id}`;
      await createRunner({ sql: jobs, ports: fakePorts().ports, config: config(dir, 'refund-w3') }).runOnce();
    } finally { rmSync(dir, { recursive: true, force: true }); }
    expect((await getJob(jobs, id)).state).toBe('done');
    await deliver({ refund: httpLedgerRefund('http://ledger.test', HMAC_KEY, toLedger), alert: bot().alert });
    expect(await balance(u)).toBe(44);
    expect((await notes(u)).map((n) => n.kind)).toEqual(['job_done']);
  });

  it('an unsafe parameter that passed the door fails the job for good and the points come back', async () => {
    const { u, id } = await paidJob(3, { name: '../../x', recipientKind: 'friend', language: 'uz' }, 'greeting_video', 'video_greeting');
    const before = await balance(u);
    await failTheJob(id);
    await deliver({ refund: httpLedgerRefund('http://ledger.test', HMAC_KEY, toLedger), alert: bot().alert });
    expect(await balance(u)).toBeGreaterThan(before - 1);   // a free first greeting costs nothing, a paid one is refunded
    expect((await notes(u)).map((n) => n.kind)).toEqual(['job_failed_refunded']);
  });
});
