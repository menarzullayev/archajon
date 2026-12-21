// Decision 47: an unexpected error (or a 5xx) is recorded for the owner's grouped digest; an ApiError below 500 is not.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { flushErrorDigest, initErrorDigest, resetErrorDigests } from '@archajon/shared/error-digest';
import { createApp } from '../src/app.ts';
import { connect } from '../src/db.ts';
import { ApiError } from '../src/errors.ts';
import { call, initDataFor, makeEnv, reset, workerUrl, type Env } from './helpers.ts';

let env: Env;
const sent: string[] = [];
beforeAll(async () => {
  env = await makeEnv();
  // routes that fail on purpose; added before the first request, so the router is not built yet
  env.app.get('/__t/boom/:id', () => { throw new TypeError('user Ali Valiyev 5550001112 token 123456789:AAH-SECRET-token_VALUE initData=abc'); });
  env.app.get('/__t/client/:id', () => { throw new ApiError(404, 'NOT_FOUND'); });
  env.app.get('/__t/rate', () => { throw new ApiError(429, 'RATE_LIMITED'); });
  env.app.get('/__t/down', () => { throw new ApiError(503, 'LEDGER_UNAVAILABLE'); });
});
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); sent.length = 0; initErrorDigest('api', { send: async (t) => { sent.push(t); } }); });
afterEach(() => resetErrorDigests());

const digest = async () => { await flushErrorDigest('api'); return sent.join('\n'); };

describe('API errors reach the digest (decision 47)', () => {
  it('a thrown unexpected error is recorded by class and route PATTERN: answered INTERNAL, no id, name, token or message in the digest', async () => {
    const r = await call(env, 'GET', '/__t/boom/5550001112');
    expect(r).toMatchObject({ status: 500, json: { error: 'INTERNAL' } });
    await call(env, 'GET', '/__t/boom/42');
    const text = await digest();
    expect(text).toContain('Xatolar (api): 2 ta,');
    expect(text).toContain('1. TypeError @ GET /__t/boom/:id × 2');
    for (const leak of ['Ali', 'Valiyev', '5550001112', '123456789', 'SECRET', 'initData', '/42']) expect(text, leak).not.toContain(leak);
  });

  it('an ApiError below 500 (the client\'s mistake) is NOT recorded: nothing is sent', async () => {
    expect((await call(env, 'GET', '/__t/client/1')).status).toBe(404);
    expect((await call(env, 'GET', '/__t/rate')).status).toBe(429);
    expect((await call(env, 'GET', '/v1/me')).status).toBe(401);   // a real route: no session
    expect(await digest()).toBe('');
    expect(sent).toEqual([]);
  });

  it('an ApiError that is a 5xx (a dependency is down) IS recorded', async () => {
    expect((await call(env, 'GET', '/__t/down')).status).toBe(503);
    expect(await digest()).toContain('1. ApiError/LEDGER_UNAVAILABLE @ GET /__t/down × 1');
  });

  it('a real route failing on a dead database is recorded with its pattern', async () => {
    const dead = connect(workerUrl('coreUrl').replace(/:\d+\//, ':1/'));
    const app = createApp({ sql: dead, config: env.config, ledger: env.ledger, now: Date.now });
    const initData = initDataFor(env, { id: 7, first_name: 'Ali' });
    const res = await app.request('/v1/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData }) });
    expect(res.status).toBe(500);
    const text = await digest();
    expect(text).toMatch(/1\. \w+(\/\w+)? @ POST \/v1\/auth × 1/);
    expect(text).not.toContain('Ali');
    await dead.end();
  });

  it('a digest that cannot be sent does not change the answer', async () => {
    resetErrorDigests();
    initErrorDigest('api', { send: async () => { throw new Error('bot down'); }, log: () => {} });
    expect(await call(env, 'GET', '/__t/boom/1')).toMatchObject({ status: 500, json: { error: 'INTERNAL' } });
    await expect(flushErrorDigest('api')).resolves.toBeUndefined();
  });
});
