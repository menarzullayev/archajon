// decision 90: the Mini App says "after 14 days" from DELETION_GRACE_DAYS; the database default must be the same number.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DELETION_GRACE_DAYS } from '@archajon/shared';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env; let guest: string;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); guest = await mkUser(env, 2, 'Guest'); });

describe('account deletion grace period (decision 90)', () => {
  it('the grace period the database gives a request is DELETION_GRACE_DAYS days', async () => {
    const r = await call(env, 'POST', '/v1/me/deletion', { token: guest });
    expect(r.status).toBe(202);
    const grace = new Date(r.json.graceUntil).getTime();
    const days = (grace - Date.now()) / 86_400_000;
    expect(Math.abs(days - DELETION_GRACE_DAYS)).toBeLessThan(0.01);
  });
});
