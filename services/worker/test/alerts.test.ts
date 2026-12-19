// Owner alerts (ARCHA.28 #3): every schedule failure reaches the owner, throttled once per 6 hours per key, names only, never a token.
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { alertOwner, resetAlertThrottle } from '../src/alerts.js';
import { createScheduler, type MaintenancePort } from '../src/scheduler.js';

const sql = postgres(inject('jobsUrl'), { max: 5, onnotice: () => {} });
afterAll(() => sql.end());
beforeEach(async () => {
  resetAlertThrottle();
  await sql`update jobs.schedules set next_run_at = now() + interval '1 day', locked_by = null, locked_at = null, enabled = true, last_status = null, last_error = null`;
});

const TOKEN = '123456:SECRET-TOKEN-VALUE';
function bot(status = 200) {
  const sent: { url: string; chat_id: number; text: string }[] = [];
  const fetch = (async (url: string, init: RequestInit) => { const b = JSON.parse(String(init.body)); sent.push({ url, chat_id: b.chat_id, text: b.text }); return new Response('{}', { status }); }) as unknown as typeof globalThis.fetch;
  return { sent, fetch };
}
const failing = (message = 'boom'): MaintenancePort => ({ tx: async () => { throw new Error('no tx'); }, query: async (_s, statement) => { if (statement.includes('purge_soft_deleted') || statement.includes('ensure_audit_partitions')) throw new Error(message); return []; } });
const due = (...names: string[]) => sql`update jobs.schedules set next_run_at = now() - interval '1 minute' where name = any(${names})`;
const mk = (id: string, port: MaintenancePort, o: { botToken?: string; ownerChatId?: number; fetch?: typeof fetch; now?: () => Date } = {}) =>
  createScheduler({ sql, port, workerId: id, log: () => {}, mediaDir: '', ...o });
const lastError = async (name: string) => (await sql`select last_status, last_error from jobs.schedules where name = ${name}`)[0]!;

describe('alertOwner', () => {
  it('sends to the owner chat through the bot token, once per key per 6 hours', async () => {
    const b = bot(); const c = { botToken: TOKEN, ownerChatId: 77, fetch: b.fetch };
    const t0 = 1_800_000_000_000;
    expect(await alertOwner(c, 'k', 'one', t0)).toBe(true);
    expect(await alertOwner(c, 'k', 'two', t0 + 6 * 3600_000 - 1)).toBe(false);
    expect(await alertOwner(c, 'other', 'three', t0 + 1000)).toBe(true);
    expect(await alertOwner(c, 'k', 'four', t0 + 6 * 3600_000)).toBe(true);
    expect(b.sent.map((m) => m.text)).toEqual(['⚠️ Archajon: one', '⚠️ Archajon: three', '⚠️ Archajon: four']);
    expect(b.sent.every((m) => m.chat_id === 77 && m.url === `https://api.telegram.org/bot${TOKEN}/sendMessage`)).toBe(true);
  });
  it('cannot be delivered without a token or an owner address: it throws instead of vanishing', async () => {
    await expect(alertOwner({ ownerChatId: 1 }, 'a', 'x')).rejects.toThrow('OWNER_CHAT_ID / BOT_TOKEN not configured');
    await expect(alertOwner({ botToken: TOKEN }, 'b', 'x')).rejects.toThrow('not configured');
    await expect(alertOwner({}, 'c', 'x')).rejects.toThrow('not configured');
  });
  it('a failed delivery is not remembered as sent, and no error message ever contains the token', async () => {
    const down = (async () => { throw new Error(`connect ECONNREFUSED https://api.telegram.org/bot${TOKEN}/sendMessage`); }) as unknown as typeof fetch;
    const e1 = await alertOwner({ botToken: TOKEN, ownerChatId: 1, fetch: down }, 'x', 'hello').catch((e: Error) => e);
    expect((e1 as Error).message).toBe('telegram request failed');
    const e2 = await alertOwner({ botToken: TOKEN, ownerChatId: 1, fetch: bot(500).fetch }, 'x', 'hello').catch((e: Error) => e);
    expect((e2 as Error).message).toBe('owner alert failed (HTTP 500)');
    for (const e of [e1, e2]) expect((e as Error).message).not.toContain('SECRET');
    expect(await alertOwner({ botToken: TOKEN, ownerChatId: 1, fetch: bot().fetch }, 'x', 'hello')).toBe(true);   // the same key still goes out: the failures were not counted
  });
  it('the text is cut to 1000 characters', async () => {
    const b = bot();
    await alertOwner({ botToken: TOKEN, ownerChatId: 1, fetch: b.fetch }, 'long', 'x'.repeat(5000));
    expect(b.sent[0]!.text.length).toBe(1000);
  });
});

describe('schedule failures alert the owner', () => {
  it('a failing schedule tells the owner its NAME only (not the error text, which could hold data) and still records the error in jobs.schedules', async () => {
    const b = bot();
    await due('core.purge_soft_deleted');
    const r = await mk('al-w1', failing('user 123456 not found: secret detail'), { botToken: TOKEN, ownerChatId: 5, fetch: b.fetch }).tick();
    expect(r.failed).toEqual(['core.purge_soft_deleted']);
    expect(b.sent).toHaveLength(1);
    expect(b.sent[0]!.text).toContain('core.purge_soft_deleted');
    expect(b.sent[0]!.text).not.toMatch(/secret|123456|not found/);
    expect(await lastError('core.purge_soft_deleted')).toMatchObject({ last_status: 'failed', last_error: 'user 123456 not found: secret detail' });
  });

  it('the same schedule failing again within 6 hours does not message again; a different schedule does', async () => {
    const b = bot(); let clock = new Date('2031-01-01T00:00:00Z');
    const s = mk('al-w2', failing(), { botToken: TOKEN, ownerChatId: 5, fetch: b.fetch, now: () => clock });
    await due('core.purge_soft_deleted'); await s.tick();
    await due('core.purge_soft_deleted'); clock = new Date(clock.getTime() + 3600_000); await s.tick();
    expect(b.sent).toHaveLength(1);
    await due('core.ensure_audit_partitions'); await s.tick();
    expect(b.sent).toHaveLength(2);
    await due('core.purge_soft_deleted'); clock = new Date(clock.getTime() + 6 * 3600_000); await s.tick();
    expect(b.sent).toHaveLength(3);
  });

  it('a healthy schedule sends nothing', async () => {
    const b = bot();
    await due('core.purge_expired');
    const r = await mk('al-w3', failing(), { botToken: TOKEN, ownerChatId: 5, fetch: b.fetch }).tick();
    expect([r.ran, r.failed, b.sent.length]).toEqual([['core.purge_expired'], [], 0]);
  });

  it('no owner address or token configured: the failure is NOT silent, last_error says the alert was not delivered', async () => {
    await due('core.purge_soft_deleted');
    await mk('al-w4', failing('real reason')).tick();
    const e = await lastError('core.purge_soft_deleted');
    expect(e.last_status).toBe('failed');
    expect(String(e.last_error)).toContain('real reason');
    expect(String(e.last_error)).toContain('OWNER_CHAT_ID / BOT_TOKEN not configured');
  });

  it('a schedule that already reported the missing address (its own alert) does not repeat the sentence', async () => {
    await due('core.purge_soft_deleted');
    await mk('al-w5', failing('OWNER_CHAT_ID / BOT_TOKEN not configured: the alert was NOT delivered: ledger reconciliation')).tick();
    expect(String((await lastError('core.purge_soft_deleted')).last_error).match(/not configured/g)).toHaveLength(1);
  });

  it('Telegram being down while a schedule fails: both facts are in last_error, no token', async () => {
    const down = (async () => { throw new Error(`ECONNRESET ${TOKEN}`); }) as unknown as typeof fetch;
    await due('core.purge_soft_deleted');
    await mk('al-w6', failing('db down'), { botToken: TOKEN, ownerChatId: 5, fetch: down }).tick();
    const e = String((await lastError('core.purge_soft_deleted')).last_error);
    expect(e).toContain('db down');
    expect(e).toContain('telegram request failed');
    expect(e).not.toContain('SECRET');
  });

  it('a schedule without a handler also alerts (a missing handler is a failure like any other)', async () => {
    const b = bot();
    await sql`insert into jobs.schedules(name, cron, next_run_at) values ('test.no_handler_alert', '0 0 * * *', now() - interval '1 minute') on conflict (name) do update set next_run_at = now() - interval '1 minute', enabled = true`;
    try {
      const r = await mk('al-w7', failing(), { botToken: TOKEN, ownerChatId: 5, fetch: b.fetch }).tick();
      expect(r.failed).toEqual(['test.no_handler_alert']);
      expect(b.sent[0]!.text).toContain('test.no_handler_alert');
    } finally { await sql`delete from jobs.schedules where name = 'test.no_handler_alert'`; }
  });
});
