import type { Sql, TransactionSql } from 'postgres';
import type { SpendRefundRequest, SpendRequest } from '@archajon/shared';

type Q = Sql | TransactionSql;
type Policy = { reason: string; own: 'ref' | 'self' | null; ownPrefix?: string; refRequired?: boolean; firstFree?: boolean };

/**
 * What each purchasable item is: which ledger reason it is booked under, whether paying it grants lasting ownership
 * (a design, a pack of designs) and whether a reference (which design, which letter) is mandatory. The PRICE is not here:
 * it is read from ledger.price_catalog at the moment of the spend.
 */
export const SPEND_POLICY: Record<string, Policy> = {
  design: { reason: 'spend_design', own: 'ref', ownPrefix: 'design', refRequired: true },
  premium_3d_design: { reason: 'spend_design', own: 'ref', ownPrefix: 'design3d', refRequired: true },
  all_tree_designs: { reason: 'spend_design', own: 'self' },
  all_card_designs: { reason: 'spend_design', own: 'self' },
  video_greeting: { reason: 'spend_video', own: null, firstFree: true },
  ai_image: { reason: 'spend_ai_image', own: null },
  ai_video: { reason: 'spend_ai_video', own: null },
  retry: { reason: 'spend_retry', own: null },
  letter_unlock: { reason: 'spend_letter_unlock', own: null, refRequired: true },
};
const FREE_VIDEO = 'video_greeting_free_used';

export type SpendResult =
  | { ok: true; charged: number; balance: number; duplicate: boolean; free?: true; entryId?: number }
  | { ok: false; code: 404 | 409 | 422; error: string };

export interface SpendDeps { applyEntry: (tx: TransactionSql, userId: number, delta: number, reason: string, ref: string | null, key: string) => Promise<{ entryId: number; balance: number; duplicate: boolean }>; onCharged: (tx: TransactionSql, userId: number, delta: number, balance: number, reason: string) => Promise<void> }

const lockUser = (tx: Q, userId: number) => tx`select pg_advisory_xact_lock(hashtext(${`spend:${userId}`}))`;
const balanceOf = async (tx: Q, userId: number) => Number((await tx<{ balance: string }[]>`select balance from ledger.accounts where user_id = ${userId}`)[0]?.balance ?? 0);

export async function spend(sql: Sql, d: SpendDeps, r: SpendRequest): Promise<SpendResult> {
  const policy = SPEND_POLICY[r.itemId];
  if (!policy) return { ok: false, code: 404, error: 'UNKNOWN_ITEM' };
  if (policy.refRequired && !r.ref) return { ok: false, code: 422, error: 'REF_REQUIRED' };
  const owned = policy.own === 'ref' ? `${policy.ownPrefix}:${r.ref!.toLowerCase()}` : policy.own === 'self' ? r.itemId : null;
  return sql.begin(async (tx): Promise<SpendResult> => {
    await lockUser(tx, r.userId);   // one spend per user at a time: ownership, the free greeting and the balance are decided on one snapshot
    const [prev] = await tx<{ user_id: string; item_id: string; points: number; entry_id: string | null }[]>`select user_id, item_id, points, entry_id from ledger.spend_log where key = ${r.idempotencyKey}`;
    if (prev) {
      if (Number(prev.user_id) !== r.userId || prev.item_id !== r.itemId) return { ok: false, code: 409, error: 'KEY_REUSED' };
      return { ok: true, charged: prev.points, balance: await balanceOf(tx, r.userId), duplicate: true, ...(prev.points === 0 ? { free: true as const } : {}) };
    }
    const [price] = await tx<{ points: number }[]>`
      select points from ledger.price_catalog where item_id = ${r.itemId} and kind = 'point_cost' and valid_from <= now() and (valid_to is null or valid_to > now())`;
    if (!price) return { ok: false, code: 404, error: 'UNKNOWN_ITEM' };
    // a single tree design is also covered by owning all of them (bought or given by Pro)
    const covers = policy.ownPrefix === 'design' ? [owned, 'all_tree_designs'] : [owned];
    if (owned && (await tx`select 1 from ledger.entitlements where user_id = ${r.userId} and item_id in ${tx(covers as string[])}`).length > 0) return { ok: false, code: 409, error: 'ALREADY_OWNED' };

    let points = price.points; let free = false;
    if (policy.firstFree) {
      const first = await tx`insert into ledger.entitlements(user_id, item_id, source) values (${r.userId}, ${FREE_VIDEO}, 'points') on conflict do nothing returning 1`;
      if (first.length > 0) { points = 0; free = true; }
    }
    let entryId: number | null = null; let balance = await balanceOf(tx, r.userId);
    if (points > 0) {
      const e = await d.applyEntry(tx, r.userId, -points, policy.reason, r.ref ?? null, `spend:${r.idempotencyKey}`);   // throws AJ001 when the balance is too low: everything above rolls back
      entryId = e.entryId; balance = e.balance;
      await d.onCharged(tx, r.userId, -points, e.balance, policy.reason);
    }
    await tx`insert into ledger.spend_log(key, user_id, item_id, ref, points, entry_id) values (${r.idempotencyKey}, ${r.userId}, ${r.itemId}, ${r.ref ?? null}, ${points}, ${entryId})`;
    if (owned) await tx`insert into ledger.entitlements(user_id, item_id, source) values (${r.userId}, ${owned}, 'points')`;
    return { ok: true, charged: points, balance, duplicate: false, ...(free ? { free: true as const } : {}), ...(entryId ? { entryId } : {}) };
  });
}

export type RefundResult = { ok: true; credited: number; balance: number; duplicate: boolean } | { ok: false; code: 404; error: string };

/** Compensation for a spend whose work failed (a job that never produced a result). Idempotent; also gives back ownership and the free greeting. */
export async function refundSpend(sql: Sql, d: SpendDeps, r: SpendRefundRequest): Promise<RefundResult> {
  return sql.begin(async (tx): Promise<RefundResult> => {
    await lockUser(tx, r.userId);
    const [row] = await tx<{ user_id: string; item_id: string; ref: string | null; points: number; refunded_at: Date | null }[]>`
      select user_id, item_id, ref, points, refunded_at from ledger.spend_log where key = ${r.idempotencyKey} for update`;
    if (!row || Number(row.user_id) !== r.userId) return { ok: false, code: 404, error: 'SPEND_NOT_FOUND' };
    if (row.refunded_at) return { ok: true, credited: 0, balance: await balanceOf(tx, r.userId), duplicate: true };
    const policy = SPEND_POLICY[row.item_id];
    let balance = await balanceOf(tx, r.userId);
    if (row.points > 0) {
      const e = await d.applyEntry(tx, r.userId, row.points, 'refund', `spend:${r.idempotencyKey}`, `refund:spend:${r.idempotencyKey}`);
      balance = e.balance;
      await d.onCharged(tx, r.userId, row.points, e.balance, 'refund');
    } else if (policy?.firstFree) {
      await tx`delete from ledger.entitlements where user_id = ${r.userId} and item_id = ${FREE_VIDEO}`;   // the free greeting was not delivered: it is free again
    }
    const owned = policy?.own === 'ref' && row.ref ? `${policy.ownPrefix}:${row.ref.toLowerCase()}` : policy?.own === 'self' ? row.item_id : null;
    if (owned) await tx`delete from ledger.entitlements where user_id = ${r.userId} and item_id = ${owned} and source = 'points'`;
    await tx`update ledger.spend_log set refunded_at = now() where key = ${r.idempotencyKey}`;
    await tx`insert into ledger.audit_log(action, target_kind, target_id, details) values ('spend_refund', 'user', ${String(r.userId)}, ${tx.json({ key: r.idempotencyKey, item: row.item_id, points: row.points } as never)})`;
    return { ok: true, credited: row.points, balance, duplicate: false };
  });
}
