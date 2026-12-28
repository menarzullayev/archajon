import { randomUUID } from 'node:crypto';
import type { Sql, TransactionSql } from 'postgres';
import { CARD_ALL_ITEM, CARD_TEXT, CARD_TEXT64, DICTS, InvoicePayload, LOOK_ALL_ITEM, PRO_SUBSCRIPTION, findPack, isPremiumDesign, isPaidLookTier, parseLookItemId, type CardDesign, type InvoiceRequest } from '@archajon/shared';

type Q = Sql | TransactionSql;

export type Item =
  | { kind: 'points_pack'; itemId: string; points: number; stars: number }
  | { kind: 'subscription'; itemId: string; stars: number }
  | { kind: 'gift'; itemId: string; stars: number; giftId: string; treeId: string; ownerId: number }
  /** ARCHA.61: a premium chat-card design, owned for good once paid */
  | { kind: 'design'; itemId: string; stars: number; designId: string }
  /** owner decisions 30, 31: a tree workshop look (`look_<category>_<id>`) or the look_all bundle, owned for good once paid */
  | { kind: 'look'; itemId: string; stars: number }
  /** ARCHA.63 M9: an early opening paid with Stars: one closed letter (letterId) or the whole box of ownerId (letterId null) */
  | { kind: 'letter_unlock'; itemId: string; stars: number; letterId: number | null; ownerId: number; link: boolean };
export type Resolved = { ok: true; item: Item; invoiceId: string | null } | { ok: false; error: string };

export const INVOICE_TTL_MINUTES = 60;
export const LETTER_ONE = 'letter_unlock_stars';
export const LETTER_ALL = 'letters_unlock_all_stars';
export const MAX_OPEN_INVOICES = 10;
const INV_PREFIX = 'inv:';
const DESIGN_PREFIX = 'card_design_';
/** ARCHA.64 K4: `card_design_all` is the one purchase that opens every premium design; `card_design_<id>` (gold, atlas) was sold before and stays valid for the invoices already open. */
const isDesignId = (id: string): boolean => id === 'all' || isPremiumDesign(id);
const BAD = { ok: false as const, error: "To'lov ma'lumoti noto'g'ri." };

/** Legacy stateless payload (JSON of kind/item/user): only built-in packs and Pro, price from the shared constants. */
function legacy(userId: number, invoicePayload: string, totalAmount: number): Resolved {
  let json: unknown;
  try { json = JSON.parse(invoicePayload); } catch { return BAD; }
  const p = InvoicePayload.safeParse(json);
  if (!p.success) return BAD;
  const payload = p.data;
  if (payload.userId !== userId) return { ok: false, error: 'Bu hisob-faktura boshqa foydalanuvchiga tegishli.' };
  let item: Item;
  if (payload.kind === 'points_pack') {
    const pack = findPack(payload.itemId);
    if (!pack) return { ok: false, error: 'Bunday paket topilmadi.' };
    item = { kind: 'points_pack', itemId: pack.id, points: pack.points, stars: pack.stars };
  } else if (payload.kind === 'subscription' && payload.itemId === PRO_SUBSCRIPTION.id) {
    item = { kind: 'subscription', itemId: PRO_SUBSCRIPTION.id, stars: PRO_SUBSCRIPTION.stars };
  } else return { ok: false, error: 'Bunday mahsulot topilmadi.' };
  if (totalAmount !== item.stars) return { ok: false, error: "Narx o'zgargan. Iltimos, qaytadan urinib ko'ring." };
  return { ok: true, item, invoiceId: null };
}

/**
 * The one place that decides whether a payment is acceptable (pre-checkout and paid both call it).
 * `inv:<uuid>` payloads are backed by a ledger.invoices row created by POST /v1/invoices: price, item and gift target come from that row.
 * For a PAYMENT (money already taken) the status of the invoice does not matter: we must deliver what was paid for.
 */
export async function resolveInvoice(q: Q, userId: number, invoicePayload: string, totalAmount: number, currency: string, o: { forPayment: boolean }): Promise<Resolved> {
  if (currency !== 'XTR') return { ok: false, error: 'Faqat Telegram Stars (XTR) qabul qilinadi.' };
  if (!invoicePayload.startsWith(INV_PREFIX)) return legacy(userId, invoicePayload, totalAmount);
  if (!/^inv:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(invoicePayload)) return BAD;
  const [inv] = await q<{ id: string; user_id: string; item_id: string; stars: number; status: string; expired: boolean; meta: Record<string, unknown> }[]>`
    select id, user_id, item_id, stars, status, (expires_at is not null and expires_at <= now()) as expired, meta
    from ledger.invoices where payload = ${invoicePayload} ${o.forPayment ? q`for update` : q``}`;
  if (!inv) return { ok: false, error: 'Hisob-faktura topilmadi.' };
  if (Number(inv.user_id) !== userId) return { ok: false, error: 'Bu hisob-faktura boshqa foydalanuvchiga tegishli.' };
  if (totalAmount !== inv.stars) return { ok: false, error: "Narx o'zgargan. Iltimos, qaytadan urinib ko'ring." };
  if (!o.forPayment) {
    if (inv.status === 'paid') return { ok: false, error: "Bu hisob-faktura allaqachon to'langan." };
    if (inv.status !== 'created' || inv.expired) return { ok: false, error: "Hisob-faktura muddati tugagan. Qaytadan oching." };
  }
  const m = inv.meta;
  if (inv.item_id.startsWith('gift:')) {
    const treeId = String(m['treeId'] ?? ''); const ownerId = Number(m['ownerId']);
    if (!treeId || !Number.isInteger(ownerId)) return BAD;
    return { ok: true, invoiceId: inv.id, item: { kind: 'gift', itemId: inv.item_id, stars: inv.stars, giftId: inv.item_id.slice(5), treeId, ownerId } };
  }
  if (inv.item_id.startsWith(DESIGN_PREFIX)) {
    const designId = inv.item_id.slice(DESIGN_PREFIX.length);
    return isDesignId(designId) ? { ok: true, invoiceId: inv.id, item: { kind: 'design', itemId: inv.item_id, stars: inv.stars, designId } } : BAD;
  }
  if (inv.item_id.startsWith('look_')) {
    const parsed = parseLookItemId(inv.item_id);
    const valid = inv.item_id === LOOK_ALL_ITEM || (parsed !== null && isPaidLookTier(parsed.tier));
    return valid ? { ok: true, invoiceId: inv.id, item: { kind: 'look', itemId: inv.item_id, stars: inv.stars } } : BAD;
  }
  if (inv.item_id === LETTER_ONE || inv.item_id === LETTER_ALL) {
    const ownerId = Number(m['ownerId']); const letterId = inv.item_id === LETTER_ONE ? Number(m['letterId']) : null;
    if (!Number.isInteger(ownerId) || (inv.item_id === LETTER_ONE && !Number.isInteger(letterId))) return BAD;
    return { ok: true, invoiceId: inv.id, item: { kind: 'letter_unlock', itemId: inv.item_id, stars: inv.stars, letterId, ownerId, link: m['link'] === true } };
  }
  if (inv.item_id === PRO_SUBSCRIPTION.id) return { ok: true, invoiceId: inv.id, item: { kind: 'subscription', itemId: inv.item_id, stars: inv.stars } };
  const points = Number(m['points']);
  if (!Number.isInteger(points) || points <= 0) return BAD;
  return { ok: true, invoiceId: inv.id, item: { kind: 'points_pack', itemId: inv.item_id, points, stars: inv.stars } };
}

const NAMES = {
  uz: { pack: (n: number) => `${n} ball`, packDesc: 'Archajon: ball paketi', pro: 'Archajon Pro (30 kun)', proDesc: 'Pro obuna, har 30 kunda yangilanadi', giftDesc: "Archajon: daraxtga virtual sovg'a", designDesc: "Archajon: karta dizayni, bir marta to'lanadi va cheksiz ishlatiladi", letter: 'Maktubni oldindan ochish', letters: 'Qutidagi barcha maktublarni ochish', letterDesc: "Archajon: Yangi yildan oldin maktub(lar)ni ochish" },
  ru: { pack: (n: number) => `${n} баллов`, packDesc: 'Archajon: пакет баллов', pro: 'Archajon Pro (30 дней)', proDesc: 'Подписка Pro, продлевается каждые 30 дней', giftDesc: 'Archajon: виртуальный подарок на ёлку', designDesc: 'Archajon: дизайн открытки, платится один раз, без ограничений', letter: 'Открыть письмо заранее', letters: 'Открыть все письма в ящике', letterDesc: 'Archajon: открыть письма до Нового года' },
  en: { pack: (n: number) => `${n} points`, packDesc: 'Archajon: points pack', pro: 'Archajon Pro (30 days)', proDesc: 'Pro subscription, renews every 30 days', giftDesc: 'Archajon: a virtual gift for a tree', designDesc: 'Archajon: a card design, paid once and yours for good', letter: 'Open a letter early', letters: 'Open every letter in the box', letterDesc: 'Archajon: open letters before New Year' },
  kk: { pack: (n: number) => `${n} ұпай`, packDesc: 'Archajon: ұпай пакеті', pro: 'Archajon Pro (30 күн)', proDesc: 'Pro жазылымы, әр 30 күн сайын жаңарады', giftDesc: 'Archajon: шыршаға виртуалды сыйлық', designDesc: 'Archajon: хат дизайны, бір рет төленеді, шектеусіз', letter: 'Хатты ертерек ашу', letters: 'Қорапшадағы барлық хатты ашу', letterDesc: 'Archajon: хаттарды Жаңа жылға дейін ашу' },
  tg: { pack: (n: number) => `${n} хол`, packDesc: 'Archajon: бастаи холҳо', pro: 'Archajon Pro (30 рӯз)', proDesc: 'Обунаи Pro, ҳар 30 рӯз нав мешавад', giftDesc: 'Archajon: тӯҳфаи виртуалӣ барои арча', designDesc: 'Archajon: тарроҳии корт, як бор пардохт мешавад ва бемаҳдуд аст', letter: 'Кушодани мактуб пеш аз мӯҳлат', letters: 'Кушодани ҳамаи мактубҳо дар қуттӣ', letterDesc: 'Archajon: кушодани мактубҳо пеш аз Соли нав' },
  tr: { pack: (n: number) => `${n} puan`, packDesc: 'Archajon: puan paketi', pro: 'Archajon Pro (30 gün)', proDesc: 'Pro aboneliği, her 30 günde bir yenilenir', giftDesc: 'Archajon: ağaca sanal bir hediye', designDesc: 'Archajon: kart tasarımı, bir kez ödenir ve sınırsız kullanılır', letter: 'Mektubu erken aç', letters: 'Kutudaki tüm mektupları aç', letterDesc: 'Archajon: mektupları Yeni Yıldan önce aç' },
  ar: { pack: (n: number) => `${n} نقطة`, packDesc: 'Archajon: حزمة نقاط', pro: 'Archajon Pro (30 يومًا)', proDesc: 'اشتراك Pro يتجدد كل 30 يومًا', giftDesc: 'Archajon: هدية افتراضية للشجرة', designDesc: 'Archajon: تصميم بطاقة، يُدفع مرة واحدة ويبقى لك', letter: 'فتح الرسالة مبكرًا', letters: 'فتح كل الرسائل في الصندوق', letterDesc: 'Archajon: فتح الرسائل قبل رأس السنة' },
} as const;

export type InvoiceFailure = { code: 400 | 404 | 409 | 422 | 429 | 502; error: string };
export interface CreateInvoiceDeps { sql: Sql; createLink: (i: { title: string; description: string; payload: string; stars: number; subscriptionPeriodSeconds?: number }) => Promise<string> }

/** Creates (or reuses) an open invoice and its Telegram link. The price is read from the database catalogue here, never from the caller. */
export type CreateResult = { ok: true; invoiceId: string; link: string; stars: number; expiresAt: string } | ({ ok: false } & InvoiceFailure);
export async function createInvoice(d: CreateInvoiceDeps, r: InvoiceRequest): Promise<CreateResult> {
  // one request at a time per (user, item, tree): parallel identical requests end up with the same invoice, not several
  return d.sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`invoice:${r.userId}:${r.itemId}:${r.treeId ?? ''}`}))`;
    return createLocked({ ...d, sql: tx as unknown as Sql }, r);
  });
}

async function createLocked(d: CreateInvoiceDeps, r: InvoiceRequest): Promise<CreateResult> {
  const n = NAMES[r.lang];
  let stars: number; let title: string; let description: string; let meta: Record<string, unknown> = {}; let subscription = false;
  if (r.itemId.startsWith('look_')) return createLookInvoice(d, r);
  if (r.itemId === LETTER_ONE || r.itemId === LETTER_ALL) return createLetterInvoice(d, r);
  const [gift] = await d.sql<{ stars: number; name_uz: string; name_ru: string | null; name_en: string | null }[]>`
    select stars, name_uz, name_ru, name_en from ledger.gift_catalog where id = ${r.itemId} and active`;
  if (gift) {
    if (!r.treeId || !r.ownerId) return { ok: false, code: 422, error: 'GIFT_TARGET_REQUIRED' };
    if (r.ownerId === r.userId) return { ok: false, code: 422, error: 'GIFT_TO_SELF' };
    stars = gift.stars; title = (r.lang === 'ru' ? gift.name_ru : r.lang === 'en' ? gift.name_en : gift.name_uz) ?? gift.name_uz; description = n.giftDesc;
    meta = { treeId: r.treeId, ownerId: r.ownerId };
  } else {
    const [row] = await d.sql<{ item_id: string; kind: string; points: number | null; stars: number }[]>`
      select item_id, kind, points, stars from ledger.price_catalog
      where item_id = ${r.itemId} and kind in ('points_pack', 'subscription', 'design_unlock') and valid_from <= now() and (valid_to is null or valid_to > now())`;
    if (!row) return { ok: false, code: 404, error: 'UNKNOWN_ITEM' };
    stars = row.stars;
    if (row.kind === 'subscription') { subscription = true; title = n.pro; description = n.proDesc; }
    else if (row.kind === 'design_unlock') {
      const designId = row.item_id.slice(DESIGN_PREFIX.length);
      if (!row.item_id.startsWith(DESIGN_PREFIX) || !isDesignId(designId)) return { ok: false, code: 404, error: 'UNKNOWN_ITEM' };
      title = row.item_id === CARD_ALL_ITEM ? CARD_TEXT64[r.lang].packTitle : CARD_TEXT[r.lang].designs[designId as CardDesign]; description = n.designDesc; meta = { designId };
    }
    else { title = n.pack(row.points ?? 0); description = n.packDesc; meta = { points: row.points }; }
  }
  const itemId = gift ? `gift:${r.itemId}` : r.itemId;

  // the same open invoice is handed out again (no link spam); a different gift target is a different invoice
  const reuse = await d.sql<{ id: string; link: string; stars: number; expires_at: Date }[]>`
    select id, link, stars, expires_at from ledger.invoices
    where user_id = ${r.userId} and item_id = ${itemId} and status = 'created' and expires_at > now() and link is not null
      and (${gift ? d.sql`meta->>'treeId' = ${r.treeId!}` : d.sql`true`}) and stars = ${stars}
    order by created_at desc limit 1`;
  if (reuse[0]) return { ok: true, invoiceId: reuse[0].id, link: reuse[0].link, stars: reuse[0].stars, expiresAt: reuse[0].expires_at.toISOString() };

  const [open] = await d.sql<{ n: number }[]>`select count(*)::int as n from ledger.invoices where user_id = ${r.userId} and status = 'created' and expires_at > now()`;
  if (open!.n >= MAX_OPEN_INVOICES) return { ok: false, code: 429, error: 'TOO_MANY_OPEN_INVOICES' };

  const payload = `inv:${randomUUID()}`;   // 40 bytes: well inside Telegram's 128-byte invoice_payload limit
  const [row] = await d.sql<{ id: string; expires_at: Date }[]>`
    insert into ledger.invoices(user_id, item_id, stars, payload, status, expires_at, meta)
    values (${r.userId}, ${itemId}, ${stars}, ${payload}, 'created', now() + make_interval(mins => ${INVOICE_TTL_MINUTES}), ${d.sql.json(meta as never)})
    returning id, expires_at`;
  try {
    // W1-3: Telegram's createInvoiceLink is sometimes slow or drops once (real phone: ~5 s, first invoice cancelled). One retry with the same payload; an unused link is harmless.
    const input = { title, description, payload, stars, ...(subscription ? { subscriptionPeriodSeconds: PRO_SUBSCRIPTION.periodSeconds } : {}) };
    const link = await d.createLink(input).catch(() => d.createLink(input));
    await d.sql`update ledger.invoices set link = ${link} where id = ${row!.id}`;
    return { ok: true, invoiceId: row!.id, link, stars, expiresAt: row!.expires_at.toISOString() };
  } catch {
    await d.sql`update ledger.invoices set status = 'cancelled' where id = ${row!.id}`;
    return { ok: false, code: 502, error: 'TELEGRAM_INVOICE_FAILED' };
  }
}

/** Tree workshop looks (migration 0052): one paid look or the look_all bundle; price from the catalogue (kind look), owned for good once paid. */
async function createLookInvoice(d: CreateInvoiceDeps, r: InvoiceRequest): Promise<CreateResult> {
  const all = r.itemId === LOOK_ALL_ITEM;
  const parsed = all ? null : parseLookItemId(r.itemId);
  if (!all && (!parsed || !isPaidLookTier(parsed.tier))) return { ok: false, code: 400, error: 'LOOK_NOT_FOR_SALE' };
  const ownedItems = all ? [LOOK_ALL_ITEM] : [r.itemId, LOOK_ALL_ITEM];
  const owned = await d.sql`select 1 from ledger.entitlements where user_id = ${r.userId} and item_id in ${d.sql(ownedItems)}`;
  if (owned.length > 0) return { ok: false, code: 409, error: 'ALREADY_OWNED' };
  const [row] = await d.sql<{ stars: number }[]>`
    select stars from ledger.price_catalog where item_id = ${r.itemId} and kind = 'look' and valid_from <= now() and (valid_to is null or valid_to > now())`;
  if (!row) return { ok: false, code: 404, error: 'UNKNOWN_ITEM' };
  const stars = row.stars;
  const text = DICTS[r.lang];
  const title = all ? text.lookAllTitle : parsed!.tier === 'rare' ? text.lookRareTitle : text.lookInvoiceTitle;
  const description = all ? text.lookAllDesc : parsed!.tier === 'rare' ? text.lookRareDesc : text.lookInvoiceDesc;
  const meta = { look: r.itemId };
  const reuse = await d.sql<{ id: string; link: string; stars: number; expires_at: Date }[]>`
    select id, link, stars, expires_at from ledger.invoices
    where user_id = ${r.userId} and item_id = ${r.itemId} and status = 'created' and expires_at > now() and link is not null and stars = ${stars}
    order by created_at desc limit 1`;
  if (reuse[0]) return { ok: true, invoiceId: reuse[0].id, link: reuse[0].link, stars: reuse[0].stars, expiresAt: reuse[0].expires_at.toISOString() };
  const [open] = await d.sql<{ n: number }[]>`select count(*)::int as n from ledger.invoices where user_id = ${r.userId} and status = 'created' and expires_at > now()`;
  const openCount = open!.n;
  if (openCount >= MAX_OPEN_INVOICES) return { ok: false, code: 429, error: 'TOO_MANY_OPEN_INVOICES' };
  const payload = `inv:${randomUUID()}`;
  const [inv] = await d.sql<{ id: string; expires_at: Date }[]>`
    insert into ledger.invoices(user_id, item_id, stars, payload, status, expires_at, meta)
    values (${r.userId}, ${r.itemId}, ${stars}, ${payload}, 'created', now() + make_interval(mins => ${INVOICE_TTL_MINUTES}), ${d.sql.json(meta as never)})
    returning id, expires_at`;
  try {
    const input = { title, description, payload, stars };
    const link = await d.createLink(input).catch(() => d.createLink({ ...input }));
    await d.sql`update ledger.invoices set link = ${link} where id = ${inv!.id}`;
    return { ok: true, invoiceId: inv!.id, link, stars, expiresAt: inv!.expires_at.toISOString() };
  } catch {
    await d.sql`update ledger.invoices set status = 'cancelled' where id = ${inv!.id}`;
    return { ok: false, code: 502, error: 'TELEGRAM_INVOICE_FAILED' };
  }
}

/** ARCHA.63 M9: the price comes from the catalogue row (kind letter_unlock); the API says whose letter it is (the ledger never reads core). */
async function createLetterInvoice(d: CreateInvoiceDeps, r: InvoiceRequest): Promise<CreateResult> {
  const n = NAMES[r.lang];
  const all = r.itemId === LETTER_ALL;
  if (!r.ownerId || (!all && !r.letterId)) return { ok: false, code: 422, error: 'LETTER_TARGET_REQUIRED' };
  const [row] = await d.sql<{ stars: number }[]>`
    select stars from ledger.price_catalog where item_id = ${r.itemId} and kind = 'letter_unlock' and valid_from <= now() and (valid_to is null or valid_to > now())`;
  if (!row) return { ok: false, code: 404, error: 'UNKNOWN_ITEM' };
  const stars = row.stars;
  const key = String(all ? '' : r.letterId);
  const reuse = await d.sql<{ id: string; link: string; stars: number; expires_at: Date }[]>`
    select id, link, stars, expires_at from ledger.invoices
    where user_id = ${r.userId} and item_id = ${r.itemId} and status = 'created' and expires_at > now() and link is not null
      and coalesce(meta->>'letterId', '') = ${key} and coalesce(meta->>'link', '') = ${r.link ? 'true' : ''} and meta->>'ownerId' = ${String(r.ownerId)} and stars = ${stars}
    order by created_at desc limit 1`;
  if (reuse[0]) return { ok: true, invoiceId: reuse[0].id, link: reuse[0].link, stars: reuse[0].stars, expiresAt: reuse[0].expires_at.toISOString() };
  const [open] = await d.sql<{ n: number }[]>`select count(*)::int as n from ledger.invoices where user_id = ${r.userId} and status = 'created' and expires_at > now()`;
  if (open!.n >= MAX_OPEN_INVOICES) return { ok: false, code: 429, error: 'TOO_MANY_OPEN_INVOICES' };
  const payload = `inv:${randomUUID()}`;
  const meta = { ownerId: r.ownerId, ...(all ? {} : { letterId: r.letterId }), ...(r.link ? { link: true } : {}) };
  const [inv] = await d.sql<{ id: string; expires_at: Date }[]>`
    insert into ledger.invoices(user_id, item_id, stars, payload, status, expires_at, meta)
    values (${r.userId}, ${r.itemId}, ${stars}, ${payload}, 'created', now() + make_interval(mins => ${INVOICE_TTL_MINUTES}), ${d.sql.json(meta as never)})
    returning id, expires_at`;
  try {
    const input = { title: all ? n.letters : n.letter, description: n.letterDesc, payload, stars };
    const link = await d.createLink(input).catch(() => d.createLink(input));
    await d.sql`update ledger.invoices set link = ${link} where id = ${inv!.id}`;
    return { ok: true, invoiceId: inv!.id, link, stars, expiresAt: inv!.expires_at.toISOString() };
  } catch {
    await d.sql`update ledger.invoices set status = 'cancelled' where id = ${inv!.id}`;
    return { ok: false, code: 502, error: 'TELEGRAM_INVOICE_FAILED' };
  }
}
