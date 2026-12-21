// Decision 47: an unexpected handler error reaches the owner's grouped digest (by update type, no content); a blocked user is expected and does not.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushErrorDigest, initErrorDigest, resetErrorDigests } from '@archajon/shared/error-digest';
import { BotError } from 'grammy';
import { render } from '../src/notifier.js';
import { BlockedError } from '../src/ports.js';
import { U, msg, setup, uid } from './helpers.js';

const h = setup({ memoryState: true });
const sent: string[] = [];
afterAll(async () => { await h.sql.end(); });
beforeEach(() => { sent.length = 0; initErrorDigest('bot', { send: async (t) => { sent.push(t); } }); h.tg.sent.length = 0; h.tg.blocked.clear(); });
afterEach(() => { resetErrorDigests(); vi.restoreAllMocks(); });
const digest = async () => { await flushErrorDigest('bot'); return sent.join('\n'); };

describe('bot errors reach the digest (decision 47)', () => {
  it('a handler that throws is recorded by class and update TYPE only: no text, name, id or token', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const me = { ...U, id: uid(), first_name: 'Valiyev' };
    h.tg.sendMessage = async () => { throw new TypeError('chat 5550001112 token 123456789:AAH-SECRET-token_VALUE: Valiyev wrote a secret'); };
    await h.deliver(msg('/help', { from: me }));
    const text = await digest();
    expect(text).toContain('Xatolar (bot): 1 ta,');
    expect(text).toContain('1. TypeError @ update:message × 1');
    for (const leak of ['5550001112', '123456789', 'SECRET', 'Valiyev', 'secret', '/help', String(me.id)]) expect(text, leak).not.toContain(leak);
  });

  it('a person who blocked the bot (BlockedError) is expected: nothing is recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.tg.sendMessage = async () => { throw new BlockedError(); };
    await h.deliver(msg('/help', { from: { ...U, id: uid() } }));
    expect(await digest()).toBe('');
    expect(sent).toEqual([]);
  });

  it('bot.catch (the polling path) records the same way, and its place is the update type', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await h.bot.errorHandler(new BotError(new RangeError('secret 5550001112'), { update: { update_id: 1, callback_query: { id: 'x', data: 'secret-callback' } } } as never));
    await h.bot.errorHandler(new BotError(new BlockedError(), { update: { update_id: 2, message: {} } } as never));
    const text = await digest();
    expect(text).toContain('1. RangeError @ update:callback_query × 1');
    expect(text).not.toMatch(/secret|5550001112|Blocked/);
  });

  it('a failing summary delivery never throws into the handler path', async () => {
    resetErrorDigests();
    initErrorDigest('bot', { send: async () => { throw new Error('telegram down'); }, log: () => {} });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.tg.sendMessage = async () => { throw new TypeError('x'); };
    const r = await h.deliver(msg('/help', { from: { ...U, id: uid() } }));
    expect(r.status).toBe(200);
    await expect(flushErrorDigest('bot')).resolves.toBeUndefined();
  });
});

describe('the API summary as the owner sees it in the bot', () => {
  it('an admin_alert with code error_digest is rendered as its text, other codes are unchanged', () => {
    const text = 'Errors in api: 3 in 2 min\n2026-12-20 10:00-10:02 UTC\n1. TypeError @ GET /v1/trees/:id × 3';
    expect(render({ id: 1, userId: 1, kind: 'admin_alert', payload: { lang: 'uz', code: 'error_digest', text } }, 'https://example.test')).toMatchObject({ text, buttons: [[{ webApp: expect.any(String) }]] });   // 55a: every message has a button
    expect(render({ id: 2, userId: 1, kind: 'admin_alert', payload: { lang: 'uz', code: 'something_else' } }, 'https://example.test')).toMatchObject({ text: 'something_else' });
    expect(render({ id: 3, userId: 1, kind: 'admin_alert', payload: { code: 'error_digest', text: 'x'.repeat(9000) } }, 'https://example.test')!.text.length).toBe(3500);
  });
});
