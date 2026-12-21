// Qurilmalar (sign-in sessions and their client platform): each sign-in is recorded, the list shows them, "boshqa qurilmalardan chiqish" ends the others
// at once, and the refusals hold: a stranger cannot end my sessions, an old token cannot say which one is mine, a forged or unknown session id is refused.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platformOf } from '../src/devices.ts';
import { signSession } from '../src/auth.ts';
import { call, initDataFor, makeEnv, mkUser, reset, SESSION_KEY, type Env, type TgUser } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Telegram-Android/11.0';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Telegram-iOS/11.0';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0) Telegram Desktop/5.0';

/** a sign-in from a device (the user agent is what the platform list is built from) */
async function signIn(user: TgUser, ua: string): Promise<string> {
  const r = await call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, user) }, headers: { 'user-agent': ua } });
  expect(r.status).toBe(200);
  return r.json.token as string;
}

describe('platformOf (from the User-Agent, best effort)', () => {
  it('recognises the common clients and falls back to other, never to a wrong platform', () => {
    expect(platformOf(IPHONE)).toBe('ios');
    expect(platformOf(ANDROID)).toBe('android');
    expect(platformOf(DESKTOP)).toBe('tdesktop');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605 Telegram-macOS')).toBe('macos');
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0) Chrome/120')).toBe('web');
    expect(platformOf('curl/8.0')).toBe('other');
    expect(platformOf('Telegram-Bot-Thing')).toBe('other');
    expect(platformOf(undefined)).toBe('other');
    expect(platformOf('')).toBe('other');
  });
});

describe('the sign-in is recorded', () => {
  it('a login writes a session row with the platform and updates the client row', async () => {
    const u = { id: 401, first_name: 'Anvar' };
    await mkUser(env, u.id, u.first_name);
    await signIn(u, ANDROID);
    const rows = await env.admin<{ platform: string; revoked_at: Date | null }[]>`select platform, revoked_at from core.user_sessions where user_id = 401`;
    expect(rows).toEqual([{ platform: 'android', revoked_at: null }]);
    const client = await env.admin`select platform from core.user_clients where user_id = 401`;
    expect(client[0]!.platform).toBe('android');
  });
});

describe('the list', () => {
  it('shows my sign-ins newest first, with the platform, and marks only the calling token as current', async () => {
    const u = { id: 402, first_name: 'Dilshod' };
    await mkUser(env, u.id, u.first_name);
    const phone = await signIn(u, IPHONE);
    env.clock.ms += 60_000;   // a later sign-in is later on the clock
    const desk = await signIn(u, DESKTOP);
    const list = await call(env, 'GET', '/v1/me/sessions', { token: desk });
    expect(list.status).toBe(200);
    expect(list.json.sessions.map((s: { platform: string }) => s.platform)).toEqual(['tdesktop', 'ios']);
    expect(list.json.sessions.map((s: { current: boolean }) => s.current)).toEqual([true, false]);
    const fromPhone = await call(env, 'GET', '/v1/me/sessions', { token: phone });
    expect(fromPhone.json.sessions.find((s: { current: boolean }) => s.current)?.platform).toBe('ios');
  });
  it('a stranger sees none of my sessions; a session needs a login (401 without one)', async () => {
    const u = { id: 403, first_name: 'Malika' }; const s = { id: 404, first_name: 'Stranger' };
    await mkUser(env, u.id, u.first_name);
    const mine = await signIn(u, ANDROID);
    const other = await mkUser(env, s.id, s.first_name);
    expect((await call(env, 'GET', '/v1/me/sessions', { token: other })).json.sessions).toEqual([]);
    expect(mine).toBeTruthy();
    expect((await call(env, 'GET', '/v1/me/sessions')).status).toBe(401);
  });
});

describe('boshqa qurilmalardan chiqish (revoke the others)', () => {
  it('ends every other sign-in at once; their tokens are refused, mine keeps working', async () => {
    const u = { id: 405, first_name: 'Sardor' };
    await mkUser(env, u.id, u.first_name);
    const phone = await signIn(u, IPHONE);
    const tablet = await signIn(u, ANDROID);
    const desk = await signIn(u, DESKTOP);
    const r = await call(env, 'POST', '/v1/me/sessions/revoke-others', { token: desk });
    expect([r.status, r.json]).toEqual([200, { revoked: 2 }]);
    expect((await call(env, 'GET', '/v1/me', { token: phone })).status).toBe(401);
    expect((await call(env, 'GET', '/v1/me', { token: tablet })).status).toBe(401);
    expect((await call(env, 'GET', '/v1/me', { token: desk })).status).toBe(200);
    const left = await call(env, 'GET', '/v1/me/sessions', { token: desk });
    expect(left.json.sessions).toHaveLength(1);
    expect(left.json.sessions[0].current).toBe(true);
  });
  it('a stranger cannot end my sessions: revoking as the stranger touches only the stranger', async () => {
    const u = { id: 406, first_name: 'Nargiza' }; const s = { id: 407, first_name: 'Other' };
    await mkUser(env, u.id, u.first_name);
    const mine = await signIn(u, IPHONE);
    const strangerToken = await signIn(s, DESKTOP);
    await call(env, 'POST', '/v1/me/sessions/revoke-others', { token: strangerToken });
    expect((await call(env, 'GET', '/v1/me', { token: mine })).status).toBe(200);
  });
  it('an old token (issued before the list) cannot say which sign-in is mine: 409 SESSION_NOT_TRACKED, nothing is revoked', async () => {
    const u = { id: 408, first_name: 'Gulnoza' };
    const oldToken = await mkUser(env, u.id, u.first_name);
    const phone = await signIn(u, IPHONE);
    const r = await call(env, 'POST', '/v1/me/sessions/revoke-others', { token: oldToken });
    expect([r.status, r.json.error]).toEqual([409, 'SESSION_NOT_TRACKED']);
    expect((await call(env, 'GET', '/v1/me', { token: phone })).status).toBe(200);
  });
  it('a token that names a session row which does not exist (or was revoked) is refused 401', async () => {
    const u = { id: 409, first_name: 'Ruxshona' };
    await mkUser(env, u.id, u.first_name);
    const forged = signSession(u.id, env.clock.ms, 900, SESSION_KEY, randomUUID());
    expect((await call(env, 'GET', '/v1/me', { token: forged })).status).toBe(401);
    const live = await signIn(u, ANDROID);
    await env.admin`update core.user_sessions set revoked_at = now() where user_id = ${u.id}`;
    expect((await call(env, 'GET', '/v1/me', { token: live })).status).toBe(401);
  });
});
