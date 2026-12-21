// jobs.enqueue(): how the API creates a job (ARCHA.28 #1). The API connects as archajon_core: it may call the function and nothing else of jobs.
import { rmSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { ParamSchemas, parseParams, type JobKind } from '../src/params.js';
import { createRunner } from '../src/runner.js';
import { config, fakePorts, getJob, mediaDir, quiet, uid } from './helpers.js';

const core = quiet(inject('coreUrl'), 30);
const jobs = quiet(inject('jobsUrl'), 10);
// tests share one database: never leave queued jobs behind for another file's runner to claim
const clearQueue = () => jobs`delete from jobs.jobs where state = 'queued'`;
afterAll(async () => { await clearQueue(); await core.end(); await jobs.end(); });

let k = 0;
const key = () => `enq-key-${Date.now()}-${++k}`;
const enq = (user: number, kind: string, params: unknown, idem = key(), spend: string | null = null, id?: string) =>
  core<{ job_id: string; created: boolean }[]>`select * from jobs.enqueue(${user}, ${kind}, ${core.json(params as never)}, ${idem}, ${spend}, ${id ?? null})`.then((r) => r[0]!);
const sqlState = async (p: Promise<unknown>) => p.then(() => 'accepted', (e: { code?: string }) => e.code ?? 'error');

describe('jobs.enqueue: the door the API uses', () => {
  it('creates a queued job with the default attempts and remembers the spend key for the refund', async () => {
    const u = uid();
    const r = await enq(u, 'poem', { prompt: 'a fox', language: 'uz' }, key(), `job:spend-${u}`);
    expect(r.created).toBe(true);
    const j = await getJob(jobs, r.job_id);
    expect([j.state, j.attempts, j.max_attempts, Number(j.user_id), j.spend_key]).toEqual(['queued', 0, 3, u, `job:spend-${u}`]);
  });

  it('the same key again returns the same job; another user or another kind under that key is refused', async () => {
    const u = uid(); const idem = key();
    const a = await enq(u, 'poem', { prompt: 'x', language: 'en' }, idem);
    const b = await enq(u, 'poem', { prompt: 'x', language: 'en' }, idem);
    expect([b.job_id, b.created]).toEqual([a.job_id, false]);
    expect(await sqlState(enq(u + 1, 'poem', { prompt: 'x', language: 'en' }, idem))).toBe('AJ020');
    expect(await sqlState(enq(u, 'ai_image', { prompt: 'x' }, idem))).toBe('AJ020');
    expect((await jobs`select count(*)::int as n from jobs.jobs where idempotency_key = ${idem}`)[0]!.n).toBe(1);
  });

  it('the API role can call enqueue and nothing else: no read, no write, no outbox', async () => {
    await expect(core`select 1 from jobs.jobs limit 1`).rejects.toMatchObject({ code: '42501' });
    await expect(core`insert into jobs.jobs(user_id, kind, params, idempotency_key) values (1, 'poem', '{}', ${key()})`).rejects.toMatchObject({ code: '42501' });
    await expect(core`update jobs.jobs set state = 'done'`).rejects.toMatchObject({ code: '42501' });
    await expect(core`select 1 from jobs.outbox limit 1`).rejects.toMatchObject({ code: '42501' });
    await expect(core`select * from jobs.claim('x', 1)`).rejects.toMatchObject({ code: '42501' });   // claiming is the worker's job
  });

  it('no other role may enqueue: the bot, the ledger and analytics are refused, so a job can only be created through the API role', async () => {
    for (const url of [inject('botUrl'), inject('ledgerUrl'), inject('analyticsUrl')]) {
      const other = quiet(url, 1);
      try { await expect(other`select * from jobs.enqueue(${uid()}, 'poem', ${other.json({ prompt: 'x', language: 'uz' })}, ${key()}, null, null)`).rejects.toMatchObject({ code: '42501' }); }
      finally { await other.end(); }
    }
  });

  const CARD = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: 'Onajon, yangi yil muborak!', mark: true };
  // what the door must refuse and accept; the same table is run through zod (params.ts), the worker's full check
  const GOOD = [
    ['poem', { prompt: 'a fox', language: 'uz' }], ['poem', { prompt: 'a'.repeat(500), language: 'ru' }],
    ['poem', { prompt: 'x', language: 'kk' }], ['greeting_video', { name: 'Ali', recipientKind: 'friend', language: 'tg' }],
    ['ai_image', { prompt: 'x' }], ['ai_image', { prompt: 'x', inputPath: 'inputs/a.jpg' }], ['ai_video', { prompt: 'x', inputPath: 'inputs/a.jpg' }],
    ['greeting_video', { name: 'Ali', recipientKind: 'friend', language: 'en' }], ['greeting_video', { name: 'n'.repeat(32), recipientKind: 'teacher', language: 'uz' }],
    // ARCHA.61: the chat card (all 7 languages, 7 kinds, 12 designs, 3 lettering styles)
    ['card_image', CARD], ['card_video', { ...CARD, design: 'atlas', style: 'bold', language: 'ar', recipientKind: 'beloved', mark: false }], ['card_image', { ...CARD, wish: 'w'.repeat(300), name: 'n'.repeat(32) }],
    ['card_image', { ...CARD, design: 'suzani', signature: 'Hurmat bilan, Ali' }], ['card_video', { ...CARD, design: 'neon', signature: null }], ['card_image', { ...CARD, signature: 'x'.repeat(63) }],
    ['card_fonts', { name: 'Aziza', design: 'diamond', language: 'ar' }], ['card_designs', {}], ['card_preview', { ...CARD, design: 'neon', signature: 'Hurmat bilan, Ali' }], ['card_preview', CARD],
    ['card_portrait', { prompt: 'a portrait', inputPath: 'sf-1-a.jpg' }], ['card_portrait', { prompt: 'x'.repeat(500), inputPath: 'a'.repeat(260) }],
    ['card_wish', { recipientKind: 'family', language: 'tr' }], ['card_wish', { recipientKind: 'colleague', language: 'ar' }],
    // idea 2+3: the owner's picture of one tree
    ['result_picture', { treeId: '11111111-2222-4333-8444-555555555555' }],
  ] as const;
  const BAD = [
    ['result_picture', { treeId: 'not-a-uuid' }], ['result_picture', {}], ['result_picture', { treeId: '11111111-2222-4333-8444-555555555555', name: 'Ali' }],
    ['poem', {}], ['poem', { prompt: 'x' }], ['poem', { language: 'uz' }], ['poem', { prompt: '   ', language: 'uz' }], ['poem', { prompt: 'a'.repeat(501), language: 'uz' }],
    ['poem', { prompt: 5, language: 'uz' }], ['poem', { prompt: 'x', language: 'de' }], ['poem', { prompt: 'x', language: 'uz', extra: 1 }],
    ['ai_image', { prompt: 'x', inputPath: '' }], ['ai_image', { prompt: 'x', inputPath: 7 }], ['ai_image', { prompt: 'x', inputPath: 'p'.repeat(261) }], ['ai_image', {}],
    ['ai_video', { inputPath: 'a.jpg' }],
    ['greeting_video', { name: 'Ali', recipientKind: 'boss', language: 'uz' }], ['greeting_video', { name: '', recipientKind: 'friend', language: 'uz' }],
    ['greeting_video', { name: 'n'.repeat(33), recipientKind: 'friend', language: 'uz' }], ['greeting_video', { recipientKind: 'friend', language: 'uz' }],
    ['greeting_video', { name: 'Ali', recipientKind: 'friend' }],
    ['card_image', { ...CARD, design: 'comic' }], ['card_image', { ...CARD, style: 'comic' }], ['card_image', { ...CARD, recipientKind: 'boss' }], ['card_image', { ...CARD, language: 'fr' }],
    ['card_image', { ...CARD, name: '' }], ['card_image', { ...CARD, name: 'n'.repeat(33) }], ['card_image', { ...CARD, wish: '' }], ['card_image', { ...CARD, wish: 'w'.repeat(301) }],
    ['card_image', { ...CARD, mark: 'yes' }], ['card_image', { ...CARD, mark: undefined }], ['card_video', { ...CARD, extra: 1 }], ['card_video', { name: 'Ali' }],
    ['card_image', { ...CARD, signature: '' }], ['card_image', { ...CARD, signature: 'x'.repeat(64) }], ['card_image', { ...CARD, signature: 5 }],
    ['card_designs', { name: 'Aziza' }], ['card_fonts', { name: 'Aziza', design: 'comic', language: 'uz' }], ['card_fonts', { name: '', design: 'neon', language: 'uz' }], ['card_fonts', { name: 'Aziza', design: 'neon', language: 'fr' }],
    ['card_fonts', { name: 'Aziza', design: 'neon', language: 'uz', style: 'bold' }], ['card_fonts', { name: 'Aziza', design: 'neon', language: 'uz', wish: 'x' }], ['card_fonts', { name: 'Aziza', language: 'uz' }],
    ['card_preview', { ...CARD, design: 'comic' }], ['card_preview', { ...CARD, extra: 1 }], ['card_preview', { name: 'Ali' }], ['card_preview', { ...CARD, mark: 'yes' }],
    ['card_portrait', { prompt: 'a portrait' }], ['card_portrait', { inputPath: 'a.jpg' }], ['card_portrait', { prompt: '', inputPath: 'a.jpg' }], ['card_portrait', { prompt: 'x'.repeat(501), inputPath: 'a.jpg' }],
    ['card_portrait', { prompt: 'x', inputPath: '' }], ['card_portrait', { prompt: 'x', inputPath: 'a'.repeat(261) }], ['card_portrait', { prompt: 'x', inputPath: 'a.jpg', extra: 1 }],
    ['card_wish', { recipientKind: 'boss', language: 'uz' }], ['card_wish', { recipientKind: 'friend', language: 'fr' }], ['card_wish', { recipientKind: 'friend' }], ['card_wish', { recipientKind: 'friend', language: 'uz', name: 'Ali' }],
  ] as const;
  it('accepts every valid shape and refuses every invalid one, exactly as zod does', async () => {
    for (const [kind, params] of GOOD) {
      expect(await sqlState(enq(uid(), kind, params)), JSON.stringify([kind, params]).slice(0, 80)).toBe('accepted');
      expect(() => parseParams(kind as JobKind, params)).not.toThrow();
    }
    for (const [kind, params] of BAD) {
      expect(await sqlState(enq(uid(), kind, params)), JSON.stringify([kind, params]).slice(0, 80)).toBe('AJ020');
      expect(() => parseParams(kind as JobKind, params), JSON.stringify([kind, params]).slice(0, 80)).toThrow('invalid params');
    }
    expect(Object.keys(ParamSchemas).sort()).toEqual(['ai_image', 'ai_video', 'card_designs', 'card_fonts', 'card_image', 'card_portrait', 'card_preview', 'card_video', 'card_wish', 'greeting_video', 'poem', 'result_picture']);
  });
  it('structural refusals: unknown kind, bad user, bad key, params that are not an object, oversized params', async () => {
    const ok = { prompt: 'x', language: 'uz' };
    expect(await sqlState(enq(uid(), 'nope', ok))).toBe('AJ020');
    expect(await sqlState(enq(0, 'poem', ok))).toBe('AJ020');
    expect(await sqlState(enq(-5, 'poem', ok))).toBe('AJ020');
    expect(await sqlState(enq(uid(), 'poem', ok, 'short'))).toBe('AJ020');
    expect(await sqlState(enq(uid(), 'poem', ['x']))).toBe('AJ020');
    expect(await sqlState(enq(uid(), 'poem', 'text'))).toBe('AJ020');
    expect(await sqlState(enq(uid(), 'poem', { ...ok, pad: 'z'.repeat(5000) }))).toBe('AJ020');
    expect(await sqlState(enq(uid(), 'poem', ok, key(), 'short'))).toBe('23514');   // spend key too short: check constraint
    expect(await sqlState(core`select * from jobs.enqueue(${uid()}, 'poem', null, ${key()}, null, null)`)).toBe('AJ020');
  });
  it('the door checks structure only: a name with unsafe characters passes the SQL, but zod fails the job at once (permanent), and the points come back', async () => {
    await clearQueue();
    const u = uid();
    const r = await enq(u, 'greeting_video', { name: '../../etc', recipientKind: 'friend', language: 'uz' }, key(), `job:unsafe-${u}`);
    const dir = mediaDir();
    try {
      const { ports, calls } = fakePorts();
      await createRunner({ sql: jobs, ports, config: config(dir, 'enq-w1') }).runOnce();
      const j = await getJob(jobs, r.job_id);
      expect([j.state, calls.greeting.length]).toEqual(['failed', 0]);
      expect(String(j.error)).toContain('invalid params');
      expect((await jobs`select payload from jobs.outbox where payload->>'jobId' = ${r.job_id}`)[0]!.payload).toMatchObject({ ok: false, userId: u });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('race: 30 identical requests create one job, and exactly one of them is "created"', async () => {
    const u = uid(); const idem = key(); const id = crypto.randomUUID();
    const rs = await Promise.all(Array.from({ length: 30 }, () => enq(u, 'poem', { prompt: 'race', language: 'uz' }, idem, `job:race-${u}`, id)));
    expect(rs.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(rs.map((r) => r.job_id))).toEqual(new Set([id]));
    expect((await jobs`select count(*)::int as n from jobs.jobs where idempotency_key = ${idem}`)[0]!.n).toBe(1);
  });
  it('race: 30 different requests create 30 jobs', async () => {
    const u = uid();
    const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => enq(u, 'poem', { prompt: `p${i}`, language: 'en' })));
    expect(new Set(rs.map((r) => r.job_id)).size).toBe(30);
    expect(rs.every((r) => r.created)).toBe(true);
  });
  it('an enqueued job is picked up and finished by the runner like any other', async () => {
    await clearQueue();
    const u = uid(); const dir = mediaDir();
    try {
      const r = await enq(u, 'poem', { prompt: 'moon', language: 'uz' }, key(), `job:ok-${u}`);
      const { ports } = fakePorts();
      await createRunner({ sql: jobs, ports, config: config(dir, 'enq-w2') }).runOnce();
      expect((await getJob(jobs, r.job_id)).state).toBe('done');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
