import type { Hono } from 'hono';
import { z } from 'zod';
import { LANGS, LOOKS, LOOK_CATEGORIES, lookCatalogPrice, lookItemId, ownsLook, resolveLook, type LookCategory } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import type { Sql } from '../db.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';

const ids = <C extends LookCategory>(c: C) => LOOKS[c].map((i) => i.id) as [string, ...string[]];
const choice = <C extends LookCategory>(c: C) => z.enum(ids(c));
/** Tree workshop (owner decisions 30, 31): the caller chooses one look per category; only looks they own may be saved. */
export const LookBody = z
  .strictObject({ theme: choice('theme').optional(), sky: choice('sky').optional(), star: choice('star').optional(), icons: choice('icons').optional() })
  .refine((b) => LOOK_CATEGORIES.some((c) => b[c] !== undefined));
/** A purchasable look (`look_<category>_<id>`) or the `look_all` bundle; the ledger decides whether it is for sale. */
export const LookItemBody = z.strictObject({ item: z.string().regex(/^look_[a-z0-9_]{2,40}$/) });

const INVOICE_ERRORS: Record<string, [ApiError['status'], string]> = {
  LOOK_NOT_FOR_SALE: [400, 'LOOK_NOT_FOR_SALE'], UNKNOWN_ITEM: [404, 'UNKNOWN_ITEM'], ALREADY_OWNED: [409, 'ALREADY_OWNED'],
  TOO_MANY_OPEN_INVOICES: [429, 'TOO_MANY_OPEN_INVOICES'], TELEGRAM_INVOICE_FAILED: [502, 'PAYMENT_UNAVAILABLE'],
};
const SPEND_ERRORS: Record<string, [ApiError['status'], string]> = {
  LOOK_NOT_FOR_SALE: [400, 'LOOK_NOT_FOR_SALE'], UNKNOWN_ITEM: [404, 'UNKNOWN_ITEM'], ALREADY_OWNED: [409, 'ALREADY_OWNED'], INSUFFICIENT_POINTS: [409, 'INSUFFICIENT_POINTS'], KEY_REUSED: [409, 'KEY_REUSED'],
};

/** The catalog of looks and the caller's own selection; the ledger says what is owned (Pro unlocks every look while it lasts). */
/** Idea 50: the caller's friends as the tree level counts them: the guessers of their most guessed personal tree (real ones unless synthetic people are visible). */
export async function friendsOf(sql: Sql, uid: number): Promise<number> {
  const [r] = await sql<{ n: number }[]>`
    select coalesce(max(case when core.synthetic_visible() then guess_count else real_guess_count end), 0)::int as n
    from core.trees where owner_id = ${uid} and kind = 'personal' and deleted_at is null`;
  return r?.n ?? 0;
}

export function registerLooks(app: Hono<AppEnv>, { sql, ledger }: Deps): void {
  const entitlements = async (uid: number) => {
    try { return await ledger.entitlements(uid); } catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(502, 'PAYMENT_UNAVAILABLE'); }
  };

  app.get('/v1/looks', async (c) => {
    const uid = c.get('userId');
    const e = await entitlements(uid);
    const [u] = await sql<{ look: unknown }[]>`select look from core.users where id = ${uid}`;
    if (!u) throw new ApiError(404, 'NOT_FOUND');
    const owned = e.items.map((i) => i.id);
    const friends = await friendsOf(sql, uid);
    const items = LOOK_CATEGORIES.flatMap((category) => LOOKS[category].map((i) => {
      const price = lookCatalogPrice(i.tier);
      return { category, id: i.id, itemId: lookItemId(category, i.id), tier: i.tier, stars: price.stars, points: price.points, owned: ownsLook(owned, e.pro.active, category, i.id, friends), friends: i.friends ?? null };
    }));
    return c.json({ items, look: resolveLook(u.look, owned, e.pro.active, friends), pro: e.pro.active, friends });
  });

  app.put('/v1/me/look', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, LookBody);
    const e = await entitlements(uid);
    const owned = e.items.map((i) => i.id);
    const friends = await friendsOf(sql, uid);
    const patch: Record<string, string> = {};
    for (const category of LOOK_CATEGORIES) {
      const id = b[category];
      if (id === undefined) continue;
      if (!ownsLook(owned, e.pro.active, category, id, friends)) throw new ApiError(403, 'NOT_OWNED');
      patch[category] = id;
    }
    const [u] = await sql<{ look: unknown }[]>`update core.users set look = look || ${sql.json(patch as never)} where id = ${uid} returning look`;
    if (!u) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ look: resolveLook(u.look, owned, e.pro.active, friends) });
  });

  app.post('/v1/looks/invoice', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, LookItemBody);
    const [me] = await sql<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
    const lang = (LANGS as readonly string[]).includes(me?.language_code ?? '') ? (me!.language_code as (typeof LANGS)[number]) : 'uz';
    try {
      const inv = await ledger.createInvoice({ userId: uid, itemId: b.item, lang });
      return c.json({ invoiceId: inv.invoiceId, link: inv.link, stars: inv.stars, expiresAt: inv.expiresAt }, 201);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = INVOICE_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.post('/v1/looks/buy-with-points', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, LookItemBody);
    try {
      const s = await ledger.spend({ userId: uid, itemId: b.item, idempotencyKey: `look:${uid}:${b.item}` });
      return c.json({ charged: s.charged, balance: s.balance, duplicate: s.duplicate });
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError) { const m = SPEND_ERRORS[e.code]; if (m) throw new ApiError(m[0], m[1]); }
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });
}
