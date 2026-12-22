import type { Hono } from 'hono';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import { SPIN_PITY_N, drawPrize, nextPity, prizeOf, SPIN_PRIZES } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';
import { retryInvites } from './trees.ts';

/**
 * Idea 19 (daily spin). One free spin per day in the person's own time zone (core.users.timezone, default Asia/Tashkent): the local date is stored with the spin. Extra spins: one per invited friend who really played (the same
 * count as idea 34). The draw uses the server's randomness; the person's pity counter guarantees a rare-or-better prize on the
 * SPIN_PITY_N-th spin without one. Each request carries an idempotency key: the same key returns the same spin, never a second one.
 * Spins of one person are serialised by the pity row's lock.
 */
export const SpinBody = z.strictObject({ key: z.string().uuid() });
const unit = (): number => randomInt(0, 2 ** 31) / 2 ** 31;   // [0, 1)

export function registerSpin(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/spin', async (c) => {
    const uid = c.get('userId');
    const [dayRow] = await sql<{ day: string }[]>`select (now() at time zone coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent'))::date::text as day`;
    const day = dayRow!.day;
    const [free] = await sql`select 1 from core.spin_results where user_id = ${uid} and kind = 'free' and day = ${day}::date`;
    const invites = await retryInvites(sql, uid);
    const [bonus] = await sql<{ n: number }[]>`select count(*)::int as n from core.spin_results where user_id = ${uid} and kind = 'bonus'`;
    const [pity] = await sql<{ since_rare: number }[]>`select since_rare from core.spin_pity where user_id = ${uid}`;
    const won = await sql<{ prize: string; n: number }[]>`select prize, count(*)::int as n from core.spin_results where user_id = ${uid} group by prize`;
    const count = new Map(won.map((r) => [r.prize, r.n]));
    return c.json({
      today: day,
      freeAvailable: !free,
      bonusAvailable: Math.max(0, invites - (bonus?.n ?? 0)),
      pity: { since: pity?.since_rare ?? 0, guaranteeAt: SPIN_PITY_N },
      collection: SPIN_PRIZES.map((p) => ({ id: p.id, rarity: p.rarity, glyph: p.glyph, count: count.get(p.id) ?? 0 })),
    });
  });

  app.post('/v1/spin', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, SpinBody);
    const out = await sql.begin(async (tx) => {
      await tx`insert into core.spin_pity (user_id) values (${uid}) on conflict (user_id) do nothing`;
      const [pity] = await tx<{ since_rare: number }[]>`select since_rare from core.spin_pity where user_id = ${uid} for update`;
      const [again] = await tx<{ kind: string; prize: string; rarity: string }[]>`select kind, prize, rarity from core.spin_results where user_id = ${uid} and idem_key = ${b.key}`;
      if (again) return { kind: again.kind as 'free' | 'bonus', prize: again.prize, rarity: again.rarity, replayed: true };
      const [dayRow] = await tx<{ day: string }[]>`select (now() at time zone coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent'))::date::text as day`;
      const day = dayRow!.day;
      const [free] = await tx`select 1 from core.spin_results where user_id = ${uid} and kind = 'free' and day = ${day}::date`;
      let kind: 'free' | 'bonus' = 'free';
      if (free) {
        const invites = await retryInvites(tx, uid);
        const [bonus] = await tx<{ n: number }[]>`select count(*)::int as n from core.spin_results where user_id = ${uid} and kind = 'bonus'`;
        if (invites - (bonus?.n ?? 0) <= 0) throw new ApiError(409, 'NO_SPIN');
        kind = 'bonus';
      }
      const { rarity, prize } = drawPrize(pity!.since_rare, unit(), unit());
      await tx`insert into core.spin_results (user_id, day, kind, idem_key, prize, rarity) values (${uid}, ${day}::date, ${kind}, ${b.key}, ${prize}, ${rarity})`;
      await tx`update core.spin_pity set since_rare = ${nextPity(pity!.since_rare, rarity)} where user_id = ${uid}`;
      return { kind, prize, rarity, replayed: false };
    });
    const p = prizeOf(out.prize);
    return c.json({ kind: out.kind, replayed: out.replayed, prize: { id: out.prize, rarity: out.rarity, glyph: p?.glyph ?? '' } }, 200);
  });
}
