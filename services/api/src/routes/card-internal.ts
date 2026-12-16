import type { Hono } from 'hono';
import { z } from 'zod';
import { CARD_DESIGN_IDS, CARD_KINDS, CARD_STYLES, CARD_WISH_MAX, LANGS, cardName, designItem, isPremiumDesign, type Lang } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';
import { jobFile, startJob } from './jobs.ts';

/** ARCHA.61: card pictures are free but cost server time; animations and AI wishes cost money or provider fees, so their budget is smaller. */
export const CARD_IMAGES_PER_HOUR = 60;
export const CARD_COSTLY_PER_HOUR = 20;

const Key = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
const Name = z.string().refine((s) => { const n = cardName(s); return n.ok && n.name === s; });
const Wish = z.string().trim().min(1).max(CARD_WISH_MAX).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s));
const Look = { name: Name, recipientKind: z.enum(CARD_KINDS), language: z.enum(LANGS), design: z.enum(CARD_DESIGN_IDS), style: z.enum(CARD_STYLES), wish: Wish, mark: z.boolean() };
export const CardJobBody = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('card_image'), params: z.strictObject(Look), idempotencyKey: Key }),
  z.strictObject({ kind: z.literal('card_video'), params: z.strictObject(Look), idempotencyKey: Key }),
  /** `free`: the bot says this is one of the 3 free AI wishes of the day (the counter is the bot's); otherwise 1 point is charged. */
  z.strictObject({ kind: z.literal('card_wish'), params: z.strictObject({ recipientKind: Look.recipientKind, language: Look.language }), idempotencyKey: Key, free: z.boolean() }),
]);
export const UnlockBody = z.strictObject({ design: z.enum(CARD_DESIGN_IDS), lang: z.enum(LANGS) });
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
      designs: CARD_DESIGN_IDS.filter((d) => isPremiumDesign(d) && owned.has(designItem(d))),
      videoFree: !owned.has('card_video_free_used'),
    });
  });

  app.post('/internal/users/:id/card/unlock', async (c) => {
    const raw = await guard(c);
    const uid = userId(c);
    let b: z.infer<typeof UnlockBody>;
    try { b = UnlockBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    if (!isPremiumDesign(b.design)) throw new ApiError(404, 'UNKNOWN_ITEM');   // a free design has nothing to buy
    if ((await entitlements(uid)).items.some((i) => i.id === designItem(b.design))) throw new ApiError(409, 'ALREADY_OWNED');
    try {
      const r = await ledger.createInvoice({ userId: uid, itemId: designItem(b.design), lang: b.lang });
      return c.json({ link: r.link, stars: r.stars });
    } catch (e) {
      if (e instanceof LedgerError && e.status < 500 && e.code === 'UNKNOWN_ITEM') throw new ApiError(404, 'UNKNOWN_ITEM');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  });

  app.post('/internal/users/:id/card/jobs', async (c) => {
    const raw = await guard(c);
    const uid = userId(c);
    let b: z.infer<typeof CardJobBody>;
    try { b = CardJobBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }

    if (b.kind !== 'card_wish') {
      // the name and the wish go through the same text blocklist as everything else people write
      const [bad] = await sql<{ s: string | null }[]>`select coalesce(core.text_blocked(${b.params.name}, ${b.params.language}), core.text_blocked(${b.params.wish}, ${b.params.language})) as s`;
      if (bad!.s) throw new ApiError(422, 'TEXT_BLOCKED');
    }
    const e = await entitlements(uid);
    if (b.kind !== 'card_wish' && isPremiumDesign(b.params.design) && !e.items.some((i) => i.id === designItem(b.params.design))) throw new ApiError(403, 'DESIGN_LOCKED');

    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`${b.kind === 'card_image' ? 'cj' : 'cx'}:${uid}`}, 3600, ${b.kind === 'card_image' ? CARD_IMAGES_PER_HOUR : CARD_COSTLY_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }

    // what it costs: a picture nothing; an animation 2 points (the first free, Pro unlimited: both decided by the ledger / here); an AI wish 1 point unless it is one of the free ones
    const item = b.kind === 'card_image' ? null : b.kind === 'card_video' ? (e.pro.active ? null : 'card_video') : b.free ? null : 'card_ai_wish';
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
