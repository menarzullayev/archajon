// Decision 47: an unexpected job failure is recorded for the owner's grouped digest; an expected one (PermanentError: bad params, rejected input) is not.
import postgres from 'postgres';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushErrorDigest, initErrorDigest, resetErrorDigests } from '@archajon/shared/error-digest';
import { inject } from './inject.js';
import { alertOwner } from '../src/alerts.js';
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
    expect(text).toContain('Xatolar (worker): 1 ta,');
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

describe('the worker sends the summary as an info incident', () => {
  it('one incident per 15-minute window: two summaries a window apart are two incidents', async () => {
    const sql = postgres(inject('adminUrl'), { max: 2, onnotice: () => {} });   // the test superuser reads the incident table
    try {
      await sql`delete from ops.incidents where fingerprint like 'digest:worker:%'`;
      await alertOwner({ sql, ownerChatId: 9 }, 'digest:worker:1', 'Xatolar (worker): 2 ta, 1 daqiqada', { severity: 'info', service: 'digest', detail: '1. X × 2' });
      await alertOwner({ sql, ownerChatId: 9 }, 'digest:worker:2', 'Xatolar (worker): 1 ta, 1 daqiqada', { severity: 'info', service: 'digest' });
      const rows = await sql`select fingerprint, severity, title, detail from ops.incidents where fingerprint like 'digest:worker:%' order by fingerprint`;
      expect(rows.map((r) => [r['fingerprint'], r['severity'], r['title']])).toEqual([['digest:worker:1', 'info', 'Xatolar (worker): 2 ta, 1 daqiqada'], ['digest:worker:2', 'info', 'Xatolar (worker): 1 ta, 1 daqiqada']]);
      expect(rows[0]!['detail']).toBe('1. X × 2');
    } finally { await sql.end(); }
  });
});
