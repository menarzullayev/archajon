import type { Hono } from 'hono';
import { z } from 'zod';
import { CARD_ALL_ITEM, CARD_ALL_POINTS_ITEM, CARD_DESIGN_IDS, CARD_KINDS, CARD_SIGN_LINE, CARD_STYLES, CARD_WISH_MAX, LANGS, cardName, cardWishHasLink, isPremiumDesign, ownedPremiumDesigns, type Lang } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';
import { jobFile, startJob } from './jobs.ts';

/** ARCHA.61: card pictures are free but cost server time; animations and AI wishes cost money or provider fees, so their budget is smaller. */
export const CARD_IMAGES_PER_HOUR = 60;
export const CARD_COSTLY_PER_HOUR = 20;
/** The lettering collage is a free still too; it has its own budget so that looking at the styles never eats the card budget. */
export const CARD_FONTS_PER_HOUR = 60;

const Key = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const Name = z.string().refine((s) => { const n = cardName(s); return n.ok && n.name === s; });
const Wish = z.string().trim().min(1).max(CARD_WISH_MAX).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)).refine((s) => !cardWishHasLink(s));   // a link or @username never reaches a picture, whoever wrote the wish
const Look = { name: Name, recipientKind: z.enum(CARD_KINDS), language: z.enum(LANGS), design: z.enum(CARD_DESIGN_IDS), style: z.enum(CARD_STYLES), wish: Wish, mark: z.boolean(), signature: z.string().regex(CARD_SIGN_LINE).nullable().optional() };
export const CardJobBody = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('card_image'), params: z.strictObject(Look), idempotencyKey: Key }),
  z.strictObject({ kind: z.literal('card_video'), params: z.strictObject(Look), idempotencyKey: Key }),
  /** ARCHA.64 K3: the free sample (3.5 s, watermarked) of the animation a person is about to buy */
  z.strictObject({ kind: z.literal('card_preview'), params: z.strictObject(Look), idempotencyKey: Key }),
  z.strictObject({ kind: z.literal('card_fonts'), params: z.strictObject({ name: Name, design: Look.design, language: Look.language }), idempotencyKey: Key }),
  /** `free`: the bot says this is one of the 3 free AI wishes of the day (the counter is the bot's); otherwise 1 point is charged. */
  z.strictObject({ kind: z.literal('card_wish'), params: z.strictObject({ recipientKind: Look.recipientKind, language: Look.language }), idempotencyKey: Key, free: z.boolean() }),
]);
export const UnlockBody = z.strictObject({ design: z.enum(CARD_DESIGN_IDS), lang: z.enum(LANGS) });
/** The small Stars packs of the card flow (prices.ts ACTION_PACKS): what the person has too few points for, bought in Stars. */
export const PACK_ITEMS = { video: 'card_video_pack' } as const;
export const PackInvoiceBody = z.strictObject({ pack: z.enum(['video']), lang: z.enum(LANGS) });
export const UnlockPointsBody = z.strictObject({ key: z.string().regex(/^[A-Za-z0-9_-]{8,32}$/) });
export const StatusQuery = z.object({ key: Key.optional(), lang: z.enum(LANGS).optional() });

/** What the chat card needs from the server: who is Pro, which premium designs a person owns, the jobs, the unlock invoice. Protected only by the HMAC, like the other /internal routes. */
export function registerCardInternal(app: Hono<AppEnv>, deps: Deps): void {
  const { sql, config, ledger, now } = deps;
  const guard = (c: Ctx): Promise<string> => internalBody(c, config.INTERNAL_HMAC_KEY, now());
  const userId = (c: Ctx): number => {
    const uid = Number(c.req.param('id'));
    if (!Number.isSafeInteger(uid) || uid <= 0) throw new ApiError(400, 'INVALID_ID');
    return uid;
  };
  const entitlements = async (uid: number) => {
    try { return await ledger.entitlements(uid); } catch { throw new ApiError(502, 'PAYMENT_UNAVAILABLE'); }
  };

  app.get('/internal/users/:id/card', async (c) => {
    await guard(c);
    const e = await entitlements(userId(c));
    const owned = new Set(e.items.map((i) => i.id));
    return c.json({
      pro: e.pro.active,
      designs: ownedPremiumDesigns(owned),
      videoFree: !owned.has('card_video_free_used'),
    });
  });

  // ARCHA.64 K4: one Stars invoice opens every premium design; the points route below does the same through the ledger
  app.post('/internal/users/:id/card/unlock', async (c) => {
    const raw = await guard(c);
    const uid = userId(c);
    let b: z.infer<typeof UnlockBody>;
    try { b = UnlockBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    if (!isPremiumDesign(b.design)) throw new ApiError(404, 'UNKNOWN_ITEM');   // a free design has nothing to buy
    if (ownedPremiumDesigns((await entitlements(uid)).items.map((i) => i.id)).length === CARD_DESIGN_IDS.filter(isPremiumDesign).length) throw new ApiError(409, 'ALREADY_OWNED');
    try {
      const r = await ledger.createInvoice({ userId: uid, itemId: CARD_ALL_ITEM, lang: b.lang });
      return c.json({ link: r.link, stars: r.stars });
    } catch (e) {
      if (e instanceof LedgerError && e.status < 500 && e.code === 'UNKNOWN_ITEM') throw new ApiError(404, 'UNKNOWN_ITEM');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  // ARCHA.64 K3: 8 Stars -> 2 points for the full animation (the ledger prices the pack and credits the points after the verified payment)
  app.post('/internal/users/:id/card/pack-invoice', async (c) => {
    const raw = await guard(c);
    const uid = userId(c);
    let b: z.infer<typeof PackInvoiceBody>;
    try { b = PackInvoiceBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    try {
      const r = await ledger.createInvoice({ userId: uid, itemId: PACK_ITEMS[b.pack], lang: b.lang });
      return c.json({ link: r.link, stars: r.stars });
    } catch (e) {
      if (e instanceof LedgerError && e.status < 500 && e.code === 'UNKNOWN_ITEM') throw new ApiError(404, 'UNKNOWN_ITEM');
      if (e instanceof LedgerError && e.code === 'TOO_MANY_OPEN_INVOICES') throw new ApiError(429, 'TOO_MANY_OPEN_INVOICES');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.post('/internal/users/:id/card/unlock-points', async (c) => {
    const raw = await guard(c);
    const uid = userId(c);
    let b: z.infer<typeof UnlockPointsBody>;
    try { b = UnlockPointsBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    try {
      const r = await ledger.spend({ userId: uid, itemId: CARD_ALL_POINTS_ITEM, idempotencyKey: `card:${uid}:all:${b.key}` });
      return c.json({ charged: r.charged, balance: r.balance, duplicate: r.duplicate });
    } catch (e) {
      if (e instanceof LedgerError && e.code === 'INSUFFICIENT_POINTS') throw new ApiError(409, 'INSUFFICIENT_POINTS');
      if (e instanceof LedgerError && e.code === 'ALREADY_OWNED') throw new ApiError(409, 'ALREADY_OWNED');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.post('/internal/users/:id/card/jobs', async (c) => {
    const raw = await guard(c);
    const uid = userId(c);
    let b: z.infer<typeof CardJobBody>;
    try { b = CardJobBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }

    if (b.kind !== 'card_wish') {
      // the name, the wish and the sign-off go through the same text blocklist as everything else people write
      const texts = b.kind === 'card_fonts' ? [b.params.name] : [b.params.name, b.params.wish, ...(b.params.signature ? [b.params.signature] : [])];
      for (const t of texts) {
        const [bad] = await sql<{ s: string | null }[]>`select core.text_blocked(${t}, ${b.params.language}) as s`;
        if (bad!.s) throw new ApiError(422, 'TEXT_BLOCKED');
      }
    }
    const e = await entitlements(uid);
    if (b.kind !== 'card_wish' && isPremiumDesign(b.params.design) && !ownedPremiumDesigns(e.items.map((i) => i.id)).includes(b.params.design)) throw new ApiError(403, 'DESIGN_LOCKED');

    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`${b.kind === 'card_image' ? 'cj' : b.kind === 'card_fonts' ? 'cf' : 'cx'}:${uid}`}, 3600, ${b.kind === 'card_image' ? CARD_IMAGES_PER_HOUR : b.kind === 'card_fonts' ? CARD_FONTS_PER_HOUR : CARD_COSTLY_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }

    // what it costs: a picture nothing; an animation 2 points (the first free, Pro unlimited: both decided by the ledger / here); an AI wish 1 point unless it is one of the free ones
    const item = b.kind === 'card_image' || b.kind === 'card_fonts' || b.kind === 'card_preview' ? null : b.kind === 'card_video' ? (e.pro.active ? null : 'card_video') : b.free ? null : 'card_ai_wish';
    return c.json(await startJob({ sql, ledger }, uid, b.kind, b.params, b.idempotencyKey, item), 202);
  });

  // The state of one of the person's own card jobs. A finished AI wish is checked against the text blocklist here: a blocked one is never shown, and what it cost is given back.
  app.get('/internal/users/:id/card/jobs/:jobId', async (c) => {
    await guard(c);
    const q = StatusQuery.safeParse(c.req.query());
    if (!q.success) throw new ApiError(400, 'INVALID_QUERY');
    const uid = userId(c);
    const id = c.req.param('jobId') ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new ApiError(400, 'INVALID_ID');
    const [j] = await sql<{ kind: string; state: string; result_text: string | null; has_file: boolean; refunded: boolean }[]>`select kind, state, result_text, has_file, refunded from jobs.job_status(${uid}, ${id.toLowerCase()}::uuid)`;
    if (!j || !j.kind.startsWith('card_')) throw new ApiError(404, 'NOT_FOUND');
    if (j.kind === 'card_wish' && j.state === 'done') {
      const [bad] = await sql<{ s: string | null }[]>`select core.text_blocked(${j.result_text ?? ''}, ${(q.data.lang ?? null) as Lang | null}) as s`;
      if (bad!.s || !j.result_text?.trim()) {
        if (q.data.key) await ledger.refundSpend({ userId: uid, idempotencyKey: `job:${uid}:${q.data.key}` }).catch(() => {});   // a free wish has no spend: the ledger answers 404 and that is fine
        return c.json({ state: 'rejected', text: null, hasFile: false, refunded: !!q.data.key });
      }
    }
    return c.json({ state: j.state, text: j.result_text, hasFile: j.has_file, refunded: j.refunded });
  });

  app.get('/internal/users/:id/card/jobs/:jobId/file', async (c) => {
    await guard(c);
    const id = (c.req.param('jobId') ?? '').toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new ApiError(400, 'INVALID_ID');
    return jobFile({ sql, config }, userId(c), id);
  });
}
