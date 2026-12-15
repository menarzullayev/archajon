import { afterAll, beforeAll, expect, it } from 'vitest';
import { boot, call, expectLedgerInvariants, signup, uid, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); });
afterAll(async () => { await f.close(); });

it('boots all three services on one database', async () => {
  const p = await signup(f, uid());
  expect(p.isNew).toBe(true);
  expect((await call(f, 'GET', '/v1/me', { token: p.token })).status).toBe(200);
  expect((await call(f, 'GET', `/v1/me/balance`, { token: p.token })).json).toMatchObject({ balance: 0 });
  await expectLedgerInvariants(f, [p.id]);
});
