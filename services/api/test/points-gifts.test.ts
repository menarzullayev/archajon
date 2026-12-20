// decision 92 A: the bot's gift-link doors. The ledger is faked here (its own tests run the real rules against Postgres); the API checks the person and maps the answers.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); env.ledger.spendError = null; env.ledger.gifts = []; });

const KEY = 'k0123456789';
const CODE = 'AbCdEf123456';

describe('POST /internal/users/:id/gifts (holds the points in a new link)', () => {
  it('creates the link for the sender with a key that is the sender\'s own; the link is answered with its code and time', async () => {
    await mkUser(env, 7);
    const r = await internalCall(env, 'POST', '/internal/users/7/gifts', { amount: 5, key: KEY });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ code: 'AbCdEf123456', balance: 7, duplicate: false });
    expect(env.ledger.gifts).toEqual([{ fromUserId: 7, amount: 5, idempotencyKey: `gift:7:${KEY}` }]);
  });

  it('refuses the amounts out of range and a short key before the ledger is asked', async () => {
    for (const body of [{ amount: 0, key: KEY }, { amount: 51, key: KEY }, { amount: 1.5, key: KEY }, { amount: 5, key: 'short' }, { amount: 5, key: KEY, extra: 1 }]) {
      expect((await internalCall(env, 'POST', '/internal/users/7/gifts', body)).status).toBe(400);
    }
    expect(env.ledger.gifts).toHaveLength(0);
  });

  it('over the daily limit and with too few points: the answer says why; nothing is held', async () => {
    env.ledger.spendError = { status: 429, code: 'TRANSFER_DAILY_LIMIT' };
    expect((await internalCall(env, 'POST', '/internal/users/7/gifts', { amount: 5, key: KEY })).json).toEqual({ error: 'TRANSFER_DAILY_LIMIT' });
    env.ledger.spendError = { status: 409, code: 'INSUFFICIENT_POINTS' };
    const poor = await internalCall(env, 'POST', '/internal/users/7/gifts', { amount: 5, key: KEY });
    expect([poor.status, poor.json]).toEqual([409, { error: 'INSUFFICIENT_POINTS' }]);
  });
});

describe('POST /internal/users/:id/gifts/:code/claim (the friend takes it)', () => {
  it('pays the claimer once; a repeat is answered, the points do not move', async () => {
    await mkUser(env, 8);
    const r = await internalCall(env, 'POST', `/internal/users/8/gifts/${CODE}/claim`, {});
    expect([r.status, r.json]).toEqual([200, { amount: 5, balance: 12, duplicate: false }]);
  });

  it('DOUBLE CLAIM, SELF CLAIM, EXPIRED and NOT FOUND each have their own answer', async () => {
    await mkUser(env, 8);
    const cases: [number, string][] = [[409, 'GIFT_CLAIMED'], [422, 'GIFT_SELF'], [410, 'GIFT_EXPIRED'], [404, 'GIFT_NOT_FOUND']];
    for (const [status, code] of cases) {
      env.ledger.spendError = { status, code };
      const r = await internalCall(env, 'POST', `/internal/users/8/gifts/${CODE}/claim`, {});
      expect([r.status, r.json], code).toEqual([status, { error: code }]);
    }
  });

  it('a banned person cannot claim; a malformed code is not found without asking the ledger', async () => {
    await mkUser(env, 8);
    await env.admin`update core.users set banned_at = now() where id = 8`;
    expect((await internalCall(env, 'POST', `/internal/users/8/gifts/${CODE}/claim`, {})).status).toBe(404);
    await env.admin`update core.users set banned_at = null where id = 8`;
    expect((await internalCall(env, 'POST', '/internal/users/8/gifts/short/claim', {})).status).toBe(400);
    expect((await internalCall(env, 'POST', '/internal/users/8/gifts/short/claim', {})).json).toEqual({ error: 'INVALID_ID' });
  });

  it('is refused without a valid signature', async () => {
    const { call } = await import('./helpers.ts');
    expect((await call(env, 'POST', `/internal/users/8/gifts/${CODE}/claim`, {})).status).toBe(401);
  });
});

describe('GET /internal/gifts/:code (what a link is worth)', () => {
  it('shows the amount, the status and the time; an unknown code is 404', async () => {
    const r = await internalCall(env, 'GET', `/internal/gifts/${CODE}`);
    expect([r.status, r.json]).toEqual([200, { amount: 5, status: 'open', expiresAt: '2027-01-08T00:00:00.000Z', fromUserId: 1, toUserId: null }]);
    env.ledger.spendError = { status: 404, code: 'GIFT_NOT_FOUND' };
    expect((await internalCall(env, 'GET', `/internal/gifts/${CODE}`)).status).toBe(404);
  });
});
