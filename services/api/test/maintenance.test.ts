import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeEnv, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';
import { MAINTENANCE_TTL_MS } from '../src/maintenance.ts';

// ui.maintenance (core.app_config, set from the admin panel): while it is on, new Stars invoices, spending points and sending points are refused (503 MAINTENANCE).
let env: Env;
let leap = 0;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`delete from core.app_config where key = 'ui.maintenance'`;
  await env.admin`insert into core.users(id, first_name, language_code) values (5001, 'A', 'uz'), (5002, 'B', 'uz')`;
  env.clock.ms = Date.now() + (++leap) * 3_600_000;   // far later than any earlier test's cached read: every test starts with a fresh read
});
const setFlag = async (on: boolean) => {
  await env.admin`delete from core.app_config where key = 'ui.maintenance'`;
  await env.admin`insert into core.app_config(key, value) values ('ui.maintenance', ${env.admin.json(on)})`;
};
const later = () => { env.clock.ms += MAINTENANCE_TTL_MS + 1; };
const spend = () => internalCall(env, 'POST', '/internal/users/5001/points/spend', { itemId: 'all_tree_designs', key: `k${Math.random().toString(36).slice(2, 12)}` });
const invoice = () => internalCall(env, 'POST', '/internal/users/5001/points/invoice', { packId: 'pack_5' });
const transfer = () => internalCall(env, 'POST', '/internal/users/5001/points/transfer', { toUserId: 5002, amount: 1, key: `t${Math.random().toString(36).slice(2, 12)}` });

describe('the maintenance switch', () => {
  it('off (and absent): the bot is told so and money moves', async () => {
    expect((await internalCall(env, 'GET', '/internal/maintenance')).json).toEqual({ on: false });
    expect((await invoice()).status).toBe(200);
    expect((await spend()).status).toBe(200);
  });
  it('on: new invoices, spending and sending points answer 503 MAINTENANCE and nothing reaches the ledger', async () => {
    await setFlag(true); later();
    expect((await internalCall(env, 'GET', '/internal/maintenance')).json).toEqual({ on: true });
    const before = env.ledger.calls.length + env.ledger.invoices.length + env.ledger.spends.length;
    for (const r of [await invoice(), await spend(), await transfer()]) { expect(r.status).toBe(503); expect(r.json).toEqual({ error: 'MAINTENANCE' }); }
    expect(env.ledger.calls.length + env.ledger.invoices.length + env.ledger.spends.length).toBe(before);
  });
  it('the change shows within the cache time, not before', async () => {
    expect((await internalCall(env, 'GET', '/internal/maintenance')).json).toEqual({ on: false });   // the first read
    await setFlag(true);
    expect((await internalCall(env, 'GET', '/internal/maintenance')).json).toEqual({ on: false });   // still the cached read
    later();
    expect((await internalCall(env, 'GET', '/internal/maintenance')).json).toEqual({ on: true });
    await setFlag(false); later();
    expect((await invoice()).status).toBe(200);
  });
  it('reads stay open while it is on (balance of the bot status, not a payment)', async () => {
    await setFlag(true); later();
    expect((await internalCall(env, 'GET', '/internal/users/5001/tree')).status).toBe(404);   // an ordinary read answers as usual
  });
  it('the maintenance read needs the HMAC', async () => {
    const { call } = await import('./helpers.ts');
    expect((await call(env, 'GET', '/internal/maintenance')).status).toBe(401);
  });
});
