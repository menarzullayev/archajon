import { needFeature } from './features.ts';
import { randomBytes } from 'node:crypto';
import { DEFAULT_GREETING_LOOK, LANGS, LINK_LETTER, linkLetterProblem, type GreetingKind, type GreetingLook } from '@archajon/shared';
import { ApiError } from './errors.ts';
import type { Deps } from './http.ts';
import { LedgerError } from './ledger-client.ts';
import { hintWords, usage } from './letters-core.ts';

/**
 * Letters by link (migration 0046): a person with NO tree writes a letter, gets a link, and the first other person who opens it becomes the
 * recipient. Everything about a link letter lives here; the tree letters in letters-core.ts are untouched (only the daily count is shared).
 */
export type Profile = { firstName: string; username?: string | undefined };
const CODE = /^[A-Za-z0-9_-]{16}$/;

/** A person who only ever used the bot has no row yet: the first link action creates it (same insert as the Mini App login, never overwrites). */
export async function ensureUser(d: Pick<Deps, 'sql'>, uid: number, p: Profile): Promise<void> {
  await d.sql`
    insert into core.users (id, username, first_name, language_code, is_premium)
    values (${uid}, ${p.username?.slice(0, 64) ?? null}, ${p.firstName.trim().slice(0, 64) || '—'}, 'uz', false)
    on conflict (id) do nothing`;
}

/** ArchaYasaBot-style: the author's text, sealed behind a link. Counts toward the daily letter limit (usage() counts both tables). */
export type Greeting = { kind: GreetingKind; name: string; opensNow: boolean; look?: GreetingLook | undefined };
export async function create(d: Deps, uid: number, body: string, anonymous: boolean, greeting: Greeting | null = null) {
  await needFeature(d, 'link_letters');
  const text = body.trim();
  if (linkLetterProblem(text)) throw new ApiError(422, 'LETTER_TEXT_INVALID');
  const [me] = await d.sql<{ language_code: string; blocked: string | null }[]>`select language_code, core.text_blocked(${text}, language_code) as blocked from core.users where id = ${uid}`;
  if (me?.blocked) throw new ApiError(422, 'TEXT_BLOCKED');
  const u0 = await usage(d, uid, null);   // reads Pro; the limit is re-checked under the lock below
  return d.sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`letters:${uid}`}, 7))`;
    const [c] = await tx<{ total: number; pending: number }[]>`
      with z as (select coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent') as tz),
           b as (select (date_trunc('day', now() at time zone tz) at time zone tz) as s from z)
      select (select count(*)::int from core.letters l where l.author_id = ${uid} and l.created_at >= b.s)
           + (select count(*)::int from core.link_letters k where k.author_id = ${uid} and k.created_at >= b.s) as total,
             (select count(*)::int from core.link_letters k where k.author_id = ${uid} and k.recipient_id is null and k.deleted_at is null and k.expires_at > now()) as pending
      from b`;
    if (c!.total >= u0.limit) throw new ApiError(429, 'LETTER_LIMIT_DAY');
    if (c!.pending >= LINK_LETTER.maxPending) throw new ApiError(429, 'LINK_PENDING_LIMIT');
    const code = randomBytes(12).toString('base64url');   // 16 url-safe characters
    const [row] = await tx<{ id: number; expires_at: Date }[]>`
      insert into core.link_letters (code, author_id, body, anonymous, expires_at, greeting_kind, greeting_name, opens_now, greeting_look)
      values (${code}, ${uid}, ${text}, ${anonymous}, now() + make_interval(days => ${LINK_LETTER.ttlDays}), ${greeting?.kind ?? null}, ${greeting?.name ?? null}, ${greeting?.opensNow ?? false}, ${greeting?.look ?? DEFAULT_GREETING_LOOK})
      returning id, expires_at`;
    return { id: row!.id, code, expiresAt: row!.expires_at, remaining: Math.max(0, u0.limit - c!.total - 1) };
  });
}

/** The first other person to open the link takes the letter; the same person opening it again gets the same answer (status 'again'). */
export async function claim(d: Deps, uid: number, code: string) {
  await needFeature(d, 'link_letters');
  if (!CODE.test(code)) throw new ApiError(404, 'LINK_NOT_FOUND');
  const took = await d.sql.begin(async (tx) => {
    const [r] = await tx<{ id: number; author_id: number; anonymous: boolean; opens_at: Date }[]>`
      update core.link_letters l
         set recipient_id = ${uid}, claimed_at = now(),
             opens_at = case when l.opens_now then now() else core.next_new_year(coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent'), now()) end
       where l.code = ${code} and l.recipient_id is null and l.deleted_at is null and l.expires_at > now() and l.author_id <> ${uid}
         and not exists (select 1 from core.user_blocks b where b.blocker = ${uid} and b.blocked = l.author_id)
       returning l.id, l.author_id, l.anonymous, l.opens_at`;
    // M3-style push to the author: it never names the recipient
    if (r) await tx`select core.enqueue_notification(${r.author_id}, 'link_letter_claimed', ${tx.json({ id: r.id } as never)}, ${`lkclaim:${r.id}`}, false)`;
    return r;
  });
  if (took) return { status: 'claimed' as const, id: took.id, anonymous: took.anonymous, opensAt: took.opens_at };
  const [l] = await d.sql<{ id: number; author_id: number; recipient_id: number | null; anonymous: boolean; opens_at: Date | null; expired: boolean; blocked: boolean }[]>`
    select l.id, l.author_id, l.recipient_id, l.anonymous, l.opens_at, l.expires_at <= now() as expired,
           exists (select 1 from core.user_blocks b where b.blocker = ${uid} and b.blocked = l.author_id) as blocked
      from core.link_letters l where l.code = ${code} and l.deleted_at is null`;
  if (!l) throw new ApiError(404, 'LINK_NOT_FOUND');
  if (l.author_id === uid) throw new ApiError(409, 'OWN_LINK');
  if (l.recipient_id === uid) return { status: 'again' as const, id: l.id, anonymous: l.anonymous, opensAt: l.opens_at! };
  if (l.recipient_id !== null) throw new ApiError(409, 'LINK_TAKEN');
  if (l.expired) throw new ApiError(410, 'LINK_EXPIRED');
  if (l.blocked) throw new ApiError(403, 'BLOCKED');
  throw new ApiError(404, 'LINK_NOT_FOUND');
}

type Row = { id: number; code: string; body: string; anonymous: boolean; created_at: Date; claimed_at: Date | null; opens_at: Date | null; expires_at: Date; opened: boolean; early: boolean; name: string | null; greeting_kind: string | null; greeting_name: string | null; opens_now: boolean; reminder_requested: boolean; greeting_look: string };

/** Both directions in one call. A received letter's text and the author's name leave the server only once it is open (SQL clock); early words are computed here, like for tree letters. */
export async function list(d: Deps, uid: number) {
  const received = await d.sql<(Row & { blocked: boolean })[]>`
    select l.id, l.code, l.body, l.anonymous, l.created_at, l.claimed_at, l.opens_at, l.expires_at, core.link_letter_is_open(l.id) as opened, l.unlocked_at is not null as early,
           l.greeting_kind, l.greeting_name, l.opens_now, l.reminder_requested, l.greeting_look, u.first_name as name, exists (select 1 from core.user_blocks b where b.blocker = ${uid} and b.blocked = l.author_id) as blocked
      from core.link_letters l join core.users u on u.id = l.author_id
     where l.recipient_id = ${uid} and l.deleted_at is null order by l.claimed_at, l.id limit 200`;
  const sent = await d.sql<Row[]>`
    select l.id, l.code, l.body, l.anonymous, l.created_at, l.claimed_at, l.opens_at, l.expires_at, core.link_letter_is_open(l.id) as opened, l.unlocked_at is not null as early,
           l.greeting_kind, l.greeting_name, l.opens_now, l.reminder_requested, l.greeting_look, null::text as name
      from core.link_letters l where l.author_id = ${uid} and l.deleted_at is null order by l.created_at desc, l.id desc limit 100`;
  const now = d.now();
  return {
    received: received.map((r) => r.opened
      ? { id: r.id, opened: true as const, body: r.body, authorName: r.anonymous ? null : r.name, claimedAt: r.claimed_at, blocked: r.blocked, greeting: greetingOf(r) }
      : { id: r.id, opened: false as const, hintLetter: r.anonymous ? null : Array.from((r.name ?? '').trim().toUpperCase())[0] ?? null, hintWords: r.anonymous ? [] : hintWords(r.body, r.id, r.claimed_at!, now), claimedAt: r.claimed_at, opensAt: r.opens_at, blocked: r.blocked, greeting: greetingOf(r) }),
    sent: sent.map((r) => ({
      id: r.id, code: r.code, body: r.body, anonymous: r.anonymous, createdAt: r.created_at, opensAt: r.opens_at, expiresAt: r.expires_at, greeting: greetingOf(r),
      status: r.opened ? 'opened' as const : r.claimed_at ? 'sealed' as const : r.expires_at.getTime() <= now ? 'expired' as const : 'waiting' as const,
      canDelete: !r.opened,
    })),
  };
}

/** A greeting's shape for the Mini App and the bot; null for an ordinary link letter. */
function greetingOf(r: { greeting_kind: string | null; greeting_name: string | null; opens_now: boolean; reminder_requested: boolean; greeting_look: string }) {
  return r.greeting_kind ? { kind: r.greeting_kind, name: r.greeting_name, opensNow: r.opens_now, reminderRequested: r.reminder_requested, look: r.greeting_look } : null;
}

/** The greeting of one letter for the bot's claim answer: the envelope's name, the sender's name, the choice of time and the reminder; null for an ordinary letter. */
export async function greetingInfo(d: Deps, id: number) {
  const [r] = await d.sql<{ greeting_kind: string | null; greeting_name: string | null; opens_now: boolean; reminder_requested: boolean; greeting_look: string; sender: string }[]>`
    select l.greeting_kind, l.greeting_name, l.opens_now, l.reminder_requested, l.greeting_look, u.first_name as sender from core.link_letters l join core.users u on u.id = l.author_id where l.id = ${id}`;
  if (!r || !r.greeting_kind) return null;
  return { kind: r.greeting_kind, name: r.greeting_name, opensNow: r.opens_now, reminderRequested: r.reminder_requested, look: r.greeting_look, sender: r.sender };
}

/** "Eslatib qo'yish" on a sealed greeting: only its recipient, only before it opens; the push comes at the opening (notify_opened_link_letters). */
export async function requestReminder(d: Deps, uid: number, id: number): Promise<{ ok: boolean }> {
  await needFeature(d, 'link_letters');
  const [r] = await d.sql<{ ok: boolean }[]>`select core.greeting_request_reminder(${id}, ${uid}) as ok`;
  if (!r?.ok) throw new ApiError(404, 'NOT_FOUND');
  return { ok: true };
}

async function mine(d: Deps, uid: number, id: number) {
  const [l] = await d.sql<{ author_id: number; open: boolean }[]>`select l.author_id, core.link_letter_is_open(l.id) as open from core.link_letters l where l.id = ${id} and l.recipient_id = ${uid} and l.deleted_at is null`;
  if (!l) throw new ApiError(404, 'NOT_FOUND');   // somebody else's letter answers like a missing one
  return l;
}

/** The recipient opens one letter before its date for points (the same price as a tree letter); the key makes a retry free. */
export async function unlock(d: Deps, uid: number, id: number) {
  const l = await mine(d, uid, id);
  if (l.open) return { opened: true as const, charged: 0 };
  let spent;
  try { spent = await d.ledger.spend({ userId: uid, itemId: 'letter_unlock', idempotencyKey: `unlocklink:${uid}:${id}`, ref: `linkletter:${id}` }); }
  catch (e) { if (e instanceof ApiError) throw e; throw e instanceof LedgerError && e.code === 'INSUFFICIENT_POINTS' ? new ApiError(409, 'INSUFFICIENT_POINTS') : new ApiError(502, 'PAYMENT_UNAVAILABLE'); }
  await d.sql`update core.link_letters set unlocked_at = coalesce(unlocked_at, now()) where id = ${id} and recipient_id = ${uid}`;
  return { opened: true as const, charged: spent.charged, balance: spent.balance };
}

/** A Telegram Stars invoice (the same price as a tree letter, letter_unlock_stars) to open one closed link letter; the worker opens it when the payment arrives. */
export async function invoice(d: Deps, uid: number, id: number) {
  const l = await mine(d, uid, id);
  if (l.open) throw new ApiError(409, 'ALREADY_OPEN');
  const [me] = await d.sql<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
  const lang = (LANGS as readonly string[]).includes(me?.language_code ?? '') ? (me!.language_code as (typeof LANGS)[number]) : 'uz';
  try {
    const inv = await d.ledger.createInvoice({ userId: uid, itemId: 'letter_unlock_stars', lang, ownerId: uid, letterId: id, link: true });
    return { invoiceId: inv.invoiceId, link: inv.link, stars: inv.stars, expiresAt: inv.expiresAt };
  } catch (e) { if (e instanceof ApiError) throw e;
    throw e instanceof LedgerError && e.code === 'TOO_MANY_OPEN_INVOICES' ? new ApiError(429, 'TOO_MANY_OPEN_INVOICES') : new ApiError(502, 'PAYMENT_UNAVAILABLE');
  }
}

/** The recipient stops the author from writing to them again (same user_blocks the tree letters use). */
export async function block(d: Deps, uid: number, id: number, on: boolean) {
  const l = await mine(d, uid, id);
  if (on) await d.sql`insert into core.user_blocks(blocker, blocked) values (${uid}, ${l.author_id}) on conflict do nothing`;
  else await d.sql`delete from core.user_blocks where blocker = ${uid} and blocked = ${l.author_id}`;
  return { blocked: on };
}

/** The recipient reports the author (an ordinary user report for the moderators, with the letter id as the detail) and blocks them. */
export async function report(d: Deps, uid: number, id: number) {
  const l = await mine(d, uid, id);
  await d.sql.begin(async (tx) => {
    await tx`update core.link_letters set reported_at = coalesce(reported_at, now()) where id = ${id}`;
    await tx`insert into core.user_reports(reporter_id, target_kind, target_id, reason, details) values (${uid}, 'user', ${String(l.author_id)}, 'abuse', ${`link-letter:${id}`}) on conflict do nothing`;
    await tx`insert into core.user_blocks(blocker, blocked) values (${uid}, ${l.author_id}) on conflict do nothing`;
  });
  return { reported: true };
}

/** The author takes back a letter that is still closed (an unopened link too). A reported one is only hidden: the moderators keep the text. */
export async function remove(d: Deps, uid: number, id: number) {
  const [l] = await d.sql<{ open: boolean; reported: boolean }[]>`select core.link_letter_is_open(l.id) as open, l.reported_at is not null as reported from core.link_letters l where l.id = ${id} and l.author_id = ${uid} and l.deleted_at is null`;
  if (!l) throw new ApiError(404, 'NOT_FOUND');
  if (l.open) throw new ApiError(409, 'ALREADY_OPEN');
  if (l.reported) await d.sql`update core.link_letters set deleted_at = now() where id = ${id}`;
  else await d.sql`delete from core.link_letters where id = ${id}`;
  return { deleted: true };
}
