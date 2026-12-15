import type { Hono } from 'hono';
import { z } from 'zod';
import { DAILY_TASK_CODES } from '@archajon/shared';
import { dbCall } from '../db-errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';

export const TaskClaimBody = z.strictObject({ code: z.enum(DAILY_TASK_CODES) });

/** ARCHA.51c retention: daily gift, daily tasks, referral numbers. The database decides WHAT is owed (docs/ledger/RETENTION-DESIGN.md); the ledger books it. */
export function registerDaily(app: Hono<AppEnv>, { sql, ledger }: Deps): void {
  /** Books a claim in the ledger and marks it paid. A ledger failure is not an error for the person: the claim stays owed and the worker pays it. */
  async function pay(uid: number, kind: 'daily_gift' | 'daily_task', day: string, code: string, points: number): Promise<{ paid: boolean; balance: number | null }> {
    const ref = code ? `${day}:${code}` : day;
    try {
      const r = await ledger.credit({ userId: uid, delta: points, reason: kind, ref, idempotencyKey: `daily:${kind === 'daily_gift' ? 'gift' : 'task'}:${uid}:${ref}` });
      await sql`select core.mark_reward_paid(${kind}, ${uid}, ${ref})`;
      return { paid: true, balance: r.balance };
    } catch {
      return { paid: false, balance: null };
    }
  }

  app.get('/v1/me/daily', async (c) => {
    const [r] = await dbCall(() => sql<{ s: unknown }[]>`select core.daily_state(${c.get('userId')}) as s`);
    return c.json(r!.s as object);
  });

  app.post('/v1/me/daily/gift', async (c) => {
    const uid = c.get('userId');
    const [r] = await dbCall(() => sql<{ s: { points: number; bonus: number; streak: number; day: string } }[]>`select core.claim_daily_gift(${uid}) as s`);
    const g = r!.s;
    return c.json({ ...g, ...(await pay(uid, 'daily_gift', g.day, '', g.points)) }, 201);
  });

  app.post('/v1/me/daily/tasks/claim', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, TaskClaimBody);
    const [r] = await dbCall(() => sql<{ s: { points: number; code: string; day: string } }[]>`select core.claim_daily_task(${uid}, ${b.code}) as s`);
    const t = r!.s;
    return c.json({ ...t, ...(await pay(uid, 'daily_task', t.day, t.code, t.points)) }, 201);
  });

  // counts only: no other person's name or id ever leaves here
  app.get('/v1/me/referrals', async (c) => {
    const uid = c.get('userId');
    const [r] = await sql<{ s: object }[]>`select core.referral_stats(${uid}) as s`;
    const rewards = await ledger.referralSummary(uid).then((x) => ({ credited: x.credited, points: x.points }), () => null);
    return c.json({ ...r!.s, rewards });
  });
}
