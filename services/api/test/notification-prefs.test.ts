// Decision 98: GET/PUT /v1/me/notification-prefs — the two push switches of "Bot xabarlari" (on by default; a change is kept).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
let a: string;
beforeEach(async () => {
  await reset(env);
  a = await mkUser(env, 1, 'Alisher');
});
const get = (token: string) => call(env, 'GET', '/v1/me/notification-prefs', { token });
const put = (token: string, body: unknown) => call(env, 'PUT', '/v1/me/notification-prefs', { token, body });

describe('GET/PUT /v1/me/notification-prefs', () => {
  it('all three switches are on by default (no settings row yet)', async () => {
    const r = await get(a);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ friendAnswers: true, letters: true, reminders: true });
  });

  it('switching one off keeps the others on, and the change is what the next read shows', async () => {
    const r = await put(a, { friendAnswers: false });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ friendAnswers: false, letters: true, reminders: true });
    expect((await get(a)).json).toEqual({ friendAnswers: false, letters: true, reminders: true });
    expect((await put(a, { letters: false })).json).toEqual({ friendAnswers: false, letters: false, reminders: true });
    expect((await put(a, { reminders: false })).json).toEqual({ friendAnswers: false, letters: false, reminders: false });
    expect((await put(a, { friendAnswers: true, letters: true, reminders: true })).json).toEqual({ friendAnswers: true, letters: true, reminders: true });
  });

  it('an empty body or an unknown field is refused and changes nothing', async () => {
    expect((await put(a, {})).status).toBe(400);
    expect((await put(a, { friendAnswers: 'no' })).status).toBe(400);
    expect((await put(a, { reminders: 'no' })).status).toBe(400);
    expect((await put(a, { sound: false })).status).toBe(400);
    expect((await get(a)).json).toEqual({ friendAnswers: true, letters: true, reminders: true });
  });
});
