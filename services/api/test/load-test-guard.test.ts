import { describe, expect, it } from 'vitest';
import { LOAD_TEST_MIN_USER_ID } from '@archajon/shared';
import { telegramAvatarPort } from '../src/avatars.ts';
import { telegramDocumentPort } from '../src/documents.ts';

// Load test on prod (owner, 2026-12-21): a synthetic person never reaches the Telegram Bot API from the API service.
describe('load-test people never reach Telegram', () => {
  const calls: string[] = [];
  const fakeFetch = (async (url: string | URL | Request) => { calls.push(String(url)); return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 }); }) as typeof fetch;

  it('the avatar port answers "no photo" without a call', async () => {
    calls.length = 0;
    expect(await telegramAvatarPort('1:t', fakeFetch).fetchPhoto(LOAD_TEST_MIN_USER_ID + 7)).toBeNull();
    expect(calls).toEqual([]);
  });
  it('the document port answers "blocked" without a call', async () => {
    calls.length = 0;
    expect(await telegramDocumentPort('1:t', fakeFetch).send(LOAD_TEST_MIN_USER_ID, new Uint8Array([1]), 'a.json')).toBe('blocked');
    expect(calls).toEqual([]);
  });
  it('a real person still goes to Telegram', async () => {
    calls.length = 0;
    expect(await telegramDocumentPort('1:t', fakeFetch).send(1808327630, new Uint8Array([1]), 'a.json')).toBe('sent');
    expect(calls.length).toBe(1);
  });
});
