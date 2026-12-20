// Decision 47: an unexpected job failure is recorded for the owner's grouped digest; an expected one (PermanentError: bad params, rejected input) is not.
import postgres from 'postgres';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushErrorDigest, initErrorDigest, resetErrorDigests } from '@archajon/shared/error-digest';
import { inject } from './inject.js';
import { alertOwner, resetAlertThrottle } from '../src/alerts.js';
import { createRunner } from '../src/runner.js';
import { config, enqueue, fakePorts, mediaDir } from './helpers.js';

const sql = postgres(inject('jobsUrl'), { max: 10 });
afterAll(() => sql.end());
const sent: string[] = [];
let dir: string;
beforeEach(async () => {
  dir = mediaDir();
  await sql`delete from jobs.outbox`;
  await sql`delete from jobs.jobs`;
  sent.length = 0;
  initErrorDigest('worker', { send: async (t) => { sent.push(t); } });
});
afterEach(() => resetErrorDigests());
const run = (ports = fakePorts()) => createRunner({ sql, ports: ports.ports, config: config(dir, 'ed1') });
const digest = async () => { await flushErrorDigest('worker'); return sent.join('\n'); };

describe('worker job failures reach the digest (decision 47)', () => {
  it('a provider failure is recorded by class and job KIND: no prompt, no message, no user', async () => {
    await enqueue(sql, 'poem', { prompt: 'Ali Valiyev birthday 5550001112', language: 'uz' }, { userId: 5550001112, maxAttempts: 1 });
    await run(fakePorts({ fail: 'openai 401 key sk-SECRET-1234567890abcdef' })).runOnce();
    const text = await digest();
    expect(text).toContain('Errors in worker: 1 in');
    expect(text).toContain('1. Error @ job:poem × 1');
    for (const leak of ['Ali', 'Valiyev', '5550001112', 'openai', 'SECRET', 'sk-']) expect(text, leak).not.toContain(leak);
  });

  it('a job that can never work (invalid params: PermanentError) is NOT recorded', async () => {
    await enqueue(sql, 'poem', { prompt: '', language: 'uz' }, { maxAttempts: 5 });
    await enqueue(sql, 'greeting_video', { name: '../../etc/passwd', recipientKind: 'friend', language: 'uz' }, { maxAttempts: 5 });
    expect(await run().runOnce()).toBe(2);
    expect(await digest()).toBe('');
    expect(sent).toEqual([]);
  });

  it('several failures in one burst are one line with a count', async () => {
    for (let i = 0; i < 3; i++) await enqueue(sql, 'poem', { prompt: `p${i}`, language: 'uz' }, { maxAttempts: 1 });
    const r = run(fakePorts({ fail: 'provider down' }));
    while ((await r.runOnce()) > 0);   // the runner takes `concurrency` jobs per pass
    expect(await digest()).toContain('1. Error @ job:poem × 3');
  });
});

describe('the worker sends the summary through alertOwner', () => {
  it('one message to the owner chat; two summaries a window apart are both delivered (the per-key 6-hour throttle is not in the way)', async () => {
    resetAlertThrottle();
    const calls: { chat_id: number; text: string }[] = [];
    const f = (async (_u: string, init: RequestInit) => { calls.push(JSON.parse(String(init.body))); return new Response('{}'); }) as unknown as typeof fetch;
    const c = { botToken: '123456:SECRET-TOKEN-VALUE', ownerChatId: 9, fetch: f };
    const slot = (n: number) => `error_digest:${n}`;   // the key main.ts builds: the 15-minute slot
    await alertOwner(c, slot(1), 'Errors in worker: 2 in 1 min', 1);
    await alertOwner(c, slot(2), 'Errors in worker: 1 in 1 min', 2);
    expect(calls.map((x) => [x.chat_id, x.text])).toEqual([[9, '⚠️ Archajon: Errors in worker: 2 in 1 min'], [9, '⚠️ Archajon: Errors in worker: 1 in 1 min']]);
    resetAlertThrottle();
  });
});
