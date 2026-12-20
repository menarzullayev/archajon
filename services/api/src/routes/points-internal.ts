// ARCHA.62: what the bot's points screens need (HMAC, no session). Money rules stay in the ledger; this file only maps and checks the person.
import { needFeature } from '../features.ts';
import type { Hono } from 'hono';
import { z } from 'zod';
import { DEFAULT_ZONE, LANGS, PRO_POINTS, findPack } from '@archajon/shared';
import { anonLabel } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';
import { TRANSFER_ERRORS } from './billing.ts';

/** The three items the chat can sell without more context: Pro for points and the two "all designs" packs. The rest opens the Mini App. */
export const CHAT_SPEND_ITEMS = [PRO_POINTS.id, 'all_tree_designs', 'all_card_designs'] as const;
export const PointsSpendBody = z.strictObject({ itemId: z.enum(CHAT_SPEND_ITEMS), key: z.string().min(8).max(32) });
export const PointsInvoiceBody = z.strictObject({ packId: z.string().regex(/^pack_[0-9]{1,3}$/) });
export const PointsTransferBody = z.strictObject({ toUserId: z.number().int().positive(), amount: z.number().int().min(1).max(50), key: z.string().min(8).max(32) });
export const MarathonQuery = z.object({ kind: z.enum(['guesses', 'invites']), page: z.coerce.number().int().min(1).max(10).default(1) });
export const GiftBody = z.strictObject({ amount: z.number().int().min(1).max(50), key: z.string().min(8).max(32) });
const GIFT_CODE = /^[A-Za-z0-9_-]{12}$/;
const GIFT_ERRORS: Record<string, [ApiError['status'], string]> = {
  INSUFFICIENT_POINTS: [409, 'INSUFFICIENT_POINTS'], TRANSFER_DAILY_LIMIT: [429, 'TRANSFER_DAILY_LIMIT'], GIFT_NOT_FOUND: [404, 'GIFT_NOT_FOUND'],
  GIFT_CLAIMED: [409, 'GIFT_CLAIMED'], GIFT_SELF: [422, 'GIFT_SELF'], GIFT_EXPIRED: [410, 'GIFT_EXPIRED'],
};
export const RATING_PAGE = 10;
export const RATING_PAGES = 10;

const SPEND_ERRORS: Record<string, [ApiError['status'], string]> = {
  INSUFFICIENT_POINTS: [409, 'INSUFFICIENT_POINTS'], ALREADY_OWNED: [409, 'ALREADY_OWNED'], PRO_SUBSCRIPTION_ACTIVE: [409, 'PRO_SUBSCRIPTION_ACTIVE'],
  UNKNOWN_ITEM: [404, 'UNKNOWN_ITEM'], KEY_REUSED: [409, 'KEY_REUSED'],
};
const INVOICE_ERRORS: Record<string, [ApiError['status'], string]> = { UNKNOWN_ITEM: [404, 'UNKNOWN_ITEM'], TOO_MANY_OPEN_INVOICES: [429, 'TOO_MANY_OPEN_INVOICES'], TELEGRAM_INVOICE_FAILED: [502, 'PAYMENT_UNAVAILABLE'] };

export function registerPointsInternal(app: Hono<AppEnv>, deps: Deps): void {
  const { sql, config, ledger, now } = deps;
  const guard = (c: Ctx): Promise<string> => internalBody(c, config.INTERNAL_HMAC_KEY, now());
  const userId = (c: Ctx): number => {
    const uid = Number(c.req.param('id'));
    if (!Number.isSafeInteger(uid) || uid <= 0) throw new ApiError(400, 'INVALID_ID');
    return uid;
  };
  const body = async <S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> => {
    const raw = await guard(c);
    try { return schema.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
  };
  const langOf = async (uid: number) => {
    const [u] = await sql<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
    return (LANGS as readonly string[]).includes(u?.language_code ?? '') ? (u!.language_code as (typeof LANGS)[number]) : 'uz';
  };

  // the home screen: balance, what friends brought, Pro
  app.get('/internal/users/:id/points', async (c) => {
    await guard(c);
    const uid = userId(c);
    try {
      const [balance, ref, ent] = await Promise.all([ledger.balanceOf(uid), ledger.referralSummary(uid), ledger.entitlements(uid)]);
      return c.json({ balance, referral: { count: ref.credited, points: ref.points }, pro: { active: ent.pro.active, until: ent.pro.until ?? null } });
    } catch { throw new ApiError(502, 'PAYMENT_UNAVAILABLE'); }
  });

  // spending that needs no more context than the item: the ledger prices it, books it and (for Pro) extends the end date
  app.post('/internal/users/:id/points/spend', async (c) => {
    const uid = userId(c);
    const b = await body(c, PointsSpendBody);
    try {
      const r = await ledger.spend({ userId: uid, itemId: b.itemId, idempotencyKey: `chat:${uid}:${b.itemId}:${b.key}` });
      return c.json({ charged: r.charged, balance: r.balance, duplicate: r.duplicate, proUntil: r.proUntil ?? null });
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = SPEND_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // a Stars invoice link for one of the five packs: the ledger decides the price and credits the points only after the verified payment
  app.post('/internal/users/:id/points/invoice', async (c) => {
    const uid = userId(c);
    const b = await body(c, PointsInvoiceBody);
    const pack = findPack(b.packId);
    if (!pack) throw new ApiError(404, 'UNKNOWN_ITEM');
    try {
      const inv = await ledger.createInvoice({ userId: uid, itemId: pack.id, lang: await langOf(uid) });
      return c.json({ link: inv.link, stars: inv.stars, points: pack.points });
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = INVOICE_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // a gift of points to a friend the person picked with Telegram's own user picker (the id comes from Telegram, not typed)
  app.post('/internal/users/:id/points/transfer', async (c) => {
    const uid = userId(c);
    const b = await body(c, PointsTransferBody);
    await needFeature(deps, 'send_points');
    if (b.toUserId === uid) throw new ApiError(422, 'TRANSFER_SELF');
    const [to] = await sql<{ banned_at: Date | null }[]>`select banned_at from core.users where id = ${b.toUserId} and deleted_at is null`;
    if (!to || to.banned_at) throw new ApiError(404, 'NOT_FOUND');
    try {
      const r = await ledger.transfer({ fromUserId: uid, toUserId: b.toUserId, amount: b.amount, idempotencyKey: `tr:${uid}:${b.key}` });
      return c.json({ balance: r.balance, duplicate: r.duplicate });
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = TRANSFER_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // decision 92 A: a gift link for a friend: the points are held now, the link is forwarded by the person; the first other person to open it gets them
  app.post('/internal/users/:id/gifts', async (c) => {
    const uid = userId(c);
    const b = await body(c, GiftBody);
    await needFeature(deps, 'send_points');
    try {
      const r = await ledger.createGift({ fromUserId: uid, amount: b.amount, idempotencyKey: `gift:${uid}:${b.key}` });
      return c.json({ code: r.code, expiresAt: r.expiresAt, balance: r.balance, duplicate: r.duplicate });
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = GIFT_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.get('/internal/gifts/:code', async (c) => {
    await guard(c);
    const code = c.req.param('code');
    if (!GIFT_CODE.test(code)) throw new ApiError(400, 'INVALID_ID');
    try {
      return c.json(await ledger.giftInfo(code));
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = GIFT_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.post('/internal/users/:id/gifts/:code/claim', async (c) => {
    await guard(c);
    const uid = userId(c);
    const code = c.req.param('code');
    if (!GIFT_CODE.test(code)) throw new ApiError(400, 'INVALID_ID');
    await needFeature(deps, 'send_points');
    const [me] = await sql<{ banned_at: Date | null }[]>`select banned_at from core.users where id = ${uid} and deleted_at is null`;
    if (me?.banned_at) throw new ApiError(404, 'NOT_FOUND');
    try {
      const r = await ledger.claimGift(code, uid);
      return c.json({ amount: r.amount, balance: r.balance, duplicate: r.duplicate });
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = GIFT_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // today's standings of one marathon in the person's own cohort (local day + time zone): a page of 10 and the person's own place
  app.get('/internal/users/:id/marathon', async (c) => {
    await guard(c);
    const uid = userId(c);
    const q = MarathonQuery.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'INVALID_QUERY');
    // a bot-only person has no core.users row yet: the default zone applies and they are simply not ranked (me: null); a deleted person is 404
    const [p] = await sql<{ timezone: string; deleted_at: Date | null }[]>`select timezone, deleted_at from core.users where id = ${uid}`;
    if (p?.deleted_at) throw new ApiError(404, 'NOT_FOUND');
    const zone = p?.timezone ?? DEFAULT_ZONE;
    const [today] = await sql<{ day: string }[]>`select ((now() at time zone ${zone})::date)::text as day`;
    const day = today!.day;
    const rows = await sql<{ rank: number; user_id: string; first_name: string; name_hidden: boolean; score: number; total: number; mine: boolean }[]>`
      select * from core.marathon_standings(${q.data.kind}, ${day}::date, ${zone}, ${uid}, ${(q.data.page - 1) * RATING_PAGE}, ${RATING_PAGE})`;
    const total = Math.min(rows[0]?.total ?? 0, RATING_PAGE * RATING_PAGES);
    const anon = rows.some((r) => r.name_hidden && !r.mine) ? await anonLabel(sql, uid) : '';
    const name = (r: (typeof rows)[number]) => (r.mine || !r.name_hidden ? [...r.first_name.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 24).join('') : anon);
    const mine = rows.find((r) => r.mine);
    return c.json({
      day, kind: q.data.kind, page: q.data.page, pages: Math.max(1, Math.ceil(total / RATING_PAGE)), total,
      rows: rows.filter((r) => r.rank > (q.data.page - 1) * RATING_PAGE && r.rank <= q.data.page * RATING_PAGE).map((r) => ({ rank: r.rank, name: name(r), score: r.score, mine: r.mine })),
      me: mine ? { rank: mine.rank, score: mine.score } : null,
    });
  });
}
