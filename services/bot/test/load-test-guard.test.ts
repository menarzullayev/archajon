import { Bot } from 'grammy';
import { describe, expect, it } from 'vitest';
import { LOAD_TEST_MAX_CHAT_ID, LOAD_TEST_MIN_USER_ID } from '@archajon/shared';
import { loadTestGuard } from '../src/load-test-guard.js';
import { rawCall } from '../src/http-ports.js';

// Load test on prod (owner, 2026-12-21): nothing addressed to a synthetic person leaves the bot service.
describe('loadTestGuard', () => {
  const sent: string[] = [];
  const api = () => {
    const a = new Bot('123:test', { botInfo: { id: 123, is_bot: true, first_name: 'T', username: 't' } as never }).api;
    // grammY runs the transformer installed last first: the recorder stands in for the network, the guard sits in front of it
    a.config.use(async (_prev, method) => { sent.push(method); return { ok: true, result: { message_id: 1, date: 0, chat: { id: 1, type: 'private' } } } as never; });
    a.config.use(loadTestGuard);
    return a;
  };

  it('answers locally for a synthetic chat_id or user_id', async () => {
    sent.length = 0;
    const a = api();
    await a.sendMessage(LOAD_TEST_MIN_USER_ID + 1, 'hi');
    await a.setChatMenuButton({ chat_id: LOAD_TEST_MIN_USER_ID, menu_button: { type: 'default' } });
    await a.getUserProfilePhotos(LOAD_TEST_MIN_USER_ID + 2);
    await a.sendMessage(LOAD_TEST_MAX_CHAT_ID - 3, 'group hi');   // a synthetic group chat
    expect(sent).toEqual([]);
  });
  it('lets a real person and the owner through', async () => {
    sent.length = 0;
    await api().sendMessage(1808327630, 'hi');
    await api().sendMessage(-1001311523164, 'real group');
    expect(sent).toEqual(['sendMessage', 'sendMessage']);
  });
  it('rawCall never fetches for a synthetic person', async () => {
    let fetched = 0;
    const f = (async () => { fetched++; return new Response('{"ok":true,"result":1}'); }) as typeof fetch;
    expect(await rawCall('123:test', 'setChatMenuButton', { chat_id: LOAD_TEST_MIN_USER_ID }, f)).toBe(true);
    expect(fetched).toBe(0);
    expect(await rawCall('123:test', 'setChatMenuButton', { chat_id: 1808327630 }, f)).toBe(1);
    expect(fetched).toBe(1);
  });
});
