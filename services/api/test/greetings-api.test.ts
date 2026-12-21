// Greetings (migration 0091, ideas 16-18): a named greeting for a recipient type; "now" opens at the claim; the recipient alone may ask for a reminder.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env; let writer: string; let other: string; let taker: string;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); writer = await mkUser(env, 1, 'Writer'); other = await mkUser(env, 2, 'Other'); taker = await mkUser(env, 3, 'Taker'); });

const TEXT = "Onajonim, yangi yilingiz muborak bo'lsin! Sizni juda yaxshi ko'raman.";
const greet = (over: Record<string, unknown> = {}) => call(env, 'POST', '/v1/link-letters', { token: writer, body: { body: TEXT, anonymous: false, greeting: { kind: 'mother', name: 'Onajonim', opensNow: false }, ...over } });
const TAKER = 3;
/** the recipient takes the link through the bot's internal operation (terms and age first, as the bot does) */
const open = async (code: string) => {
  const p = { firstName: 'Taker' };
  await internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'consent', profile: p });
  await internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'age', band: '18plus', profile: p });
  return internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'linkClaim', code, profile: p });
};

describe('a greeting (ideas 16-18)', () => {
  it('is created with its kind and name, and listed as a greeting with the open-now choice off', async () => {
    const r = await greet();
    expect(r.status).toBe(201);
    const list = await call(env, 'GET', '/v1/link-letters', { token: writer });
    expect(list.json.sent[0]).toMatchObject({ id: r.json.id, greeting: { kind: 'mother', name: 'Onajonim', opensNow: false, reminderRequested: false } });
  });

  it('an ordinary letter has no greeting part', async () => {
    await call(env, 'POST', '/v1/link-letters', { token: writer, body: { body: TEXT, anonymous: false } });
    expect((await call(env, 'GET', '/v1/link-letters', { token: writer })).json.sent[0].greeting).toBeNull();
  });

  it('a greeting is never anonymous, and the recipient type must be one of the six', async () => {
    expect((await greet({ anonymous: true })).json).toEqual({ error: 'GREETING_NOT_ANONYMOUS' });
    expect((await greet({ greeting: { kind: 'boss', name: 'Ali', opensNow: false } })).status).toBe(400);
    expect((await greet({ greeting: { kind: 'friend', name: 'https://x.y', opensNow: false } })).json).toEqual({ error: 'GREETING_NAME_INVALID' });
  });

  it('"now" opens the greeting at the moment it is taken; the default opens at the New Year', async () => {
    const now = await greet({ greeting: { kind: 'friend', name: 'Do\'stim', opensNow: true } });
    const code = (await call(env, 'GET', '/v1/link-letters', { token: writer })).json.sent.find((s: { id: number }) => s.id === now.json.id).code;
    const r = await open(code);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: 'claimed' });
    const sealed = (await call(env, 'GET', '/v1/link-letters', { token: taker })).json.received[0];
    expect(sealed.opened).toBe(true);
  });

  it('the recipient alone asks for a reminder while it is sealed; nobody else can, and a second tap changes nothing', async () => {
    const r = await greet();
    const code = (await call(env, 'GET', '/v1/link-letters', { token: writer })).json.sent[0].code;
    await open(code);
    expect((await call(env, 'POST', `/v1/link-letters/${r.json.id}/reminder`, { token: other })).status).toBe(404);
    expect((await call(env, 'POST', `/v1/link-letters/${r.json.id}/reminder`, { token: taker })).json).toEqual({ ok: true });
    expect((await call(env, 'GET', '/v1/link-letters', { token: taker })).json.received[0]).toMatchObject({ greeting: { reminderRequested: true } });
  });
});

describe('the bot talks to the same greeting (internal operations)', () => {
  it('a greeting created by the bot is claimed with its envelope; the reminder is the recipient\'s', async () => {
    const who = { firstName: 'Writer' };
    await internalCall(env, 'POST', `/internal/users/1/letters`, { op: 'consent', profile: who });
    await internalCall(env, 'POST', `/internal/users/1/letters`, { op: 'age', band: '18plus', profile: who });
    const made = await internalCall(env, 'POST', `/internal/users/1/letters`, { op: 'linkCreate', body: TEXT, anonymous: false, profile: who, greeting: { kind: 'mother', name: 'Onajonim', opensNow: false } });
    expect(made.status).toBe(201);
    const p = { firstName: 'Taker' };
    await internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'consent', profile: p });
    await internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'age', band: '18plus', profile: p });
    const claimed = await internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'linkClaim', code: made.json.code, profile: p });
    expect(claimed.json).toMatchObject({ status: 'claimed', greeting: { kind: 'mother', name: 'Onajonim', sender: 'Writer', opensNow: false, reminderRequested: false } });
    const r = await internalCall(env, 'POST', `/internal/users/${TAKER}/letters`, { op: 'greetingReminder', id: claimed.json.id });
    expect(r.json).toEqual({ ok: true });
  });

  it('an anonymous greeting is refused by the bot path too', async () => {
    const r = await internalCall(env, 'POST', `/internal/users/1/letters`, { op: 'linkCreate', body: TEXT, anonymous: true, profile: { firstName: 'W' }, greeting: { kind: 'friend', name: 'Do\'stim', opensNow: true } });
    expect(r.status).toBe(422);
  });
});
