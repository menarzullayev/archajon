import { createHash } from 'node:crypto';
import { LANGS, LETTER_HINTS, LETTER_LIMITS } from '@archajon/shared';
import { ApiError } from './errors.ts';
import type { Deps } from './http.ts';
import { LedgerError } from './ledger-client.ts';
import { anonLabel } from './domain.ts';
import { dbCall } from './db-errors.ts';

const DAY_MS = 86_400_000;
const WORD = /[\p{L}\p{M}\p{N}'’‘ʻʼ`]+/gu;

/**
 * ARCHA.63 M8: the words of a still-closed letter that are shown early. Every 3 days after it was written one more, 3 at most.
 * Only words with at least 5 letters, never a word that starts with a capital (names) or contains a digit. The order is fixed by a hash of
 * the letter id and the word, so the same letter always shows the same words (a later call never swaps one). Computed here, from the body,
 * so the body itself never leaves the server before the letter opens.
 */
export function hintWords(body: string, letterId: number, createdAt: Date, nowMs: number): string[] {
  const n = Math.min(LETTER_HINTS.maxWords, Math.max(0, Math.floor((nowMs - createdAt.getTime()) / (LETTER_HINTS.everyDays * DAY_MS))));
  if (n === 0) return [];
  const seen = new Set<string>();
  const eligible: string[] = [];
  for (const w of body.match(WORD) ?? []) {
    const word = w.replace(/^['’‘ʻʼ`]+|['’‘ʻʼ`]+$/g, '');
    const first = [...word][0] ?? '';
    const letters = [...word.matchAll(/\p{L}/gu)].length;
    if (letters < LETTER_HINTS.minLetters || /\p{N}/u.test(word) || (first !== first.toLowerCase())) continue;
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    eligible.push(word);
  }
  const rank = (w: string) => createHash('sha256').update(`${letterId}:${w.toLowerCase()}`).digest('hex');
  return eligible.sort((a, b) => (rank(a) < rank(b) ? -1 : 1)).slice(0, n);
}

export type Usage = { total: number; tree: number; limit: number; perTree: number; resetsAt: string; pro: boolean };

/** ARCHA.63 M7: how many letters the person wrote today (their local day; deleted ones still count), their limit, and when the day ends. */
export async function usage(d: Pick<Deps, 'sql' | 'ledger'>, uid: number, treeId: string | null): Promise<Usage> {
  const pro = await d.ledger.entitlements(uid).then((e) => e.pro.active, () => false);
  const [r] = await d.sql<{ total: number; tree: number; resets_at: Date }[]>`
    with z as (select coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent') as tz),
         b as (select (date_trunc('day', now() at time zone tz) at time zone tz) as s,
                      ((date_trunc('day', now() at time zone tz) + interval '1 day') at time zone tz) as e from z)
    select (select count(*)::int from core.letters l where l.author_id = ${uid} and l.created_at >= b.s)
           + (select count(*)::int from core.link_letters k where k.author_id = ${uid} and k.created_at >= b.s) as total,
           (select count(*)::int from core.letters l where l.author_id = ${uid} and l.created_at >= b.s and l.tree_id = ${treeId}::uuid) as tree,
           b.e as resets_at from b`;
  return { total: r!.total, tree: treeId ? r!.tree : 0, limit: pro ? LETTER_LIMITS.proDaily : LETTER_LIMITS.daily, perTree: LETTER_LIMITS.perTree, resetsAt: r!.resets_at.toISOString(), pro };
}

/** One letter written: to another person's tree, or (self) to the author's own tree, sealed for one more year. */
export async function writeLetter(d: Deps, uid: number, treeId: string, body: string, self: boolean) {
  const [t0] = await d.sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${treeId} and deleted_at is null`;
  if (!t0) throw new ApiError(404, 'NOT_FOUND');
  const own = t0.owner_id === uid;
  if (own && !self) throw new ApiError(403, 'OWN_TREE');
  if (self && !own) throw new ApiError(403, 'NOT_OWN_TREE');
  // a hint = first letter of the name the author is known by on this tree (guess name, else Telegram first name); a hidden guess name gives none (ARCHA.35)
  const [n] = await d.sql<{ name: string; hidden: boolean }[]>`
    select coalesce((select display_name from core.guesses where tree_id = ${treeId} and guesser_id = ${uid} and deleted_at is null), first_name) as name,
           coalesce((select name_hidden from core.guesses where tree_id = ${treeId} and guesser_id = ${uid} and deleted_at is null), false) as hidden
    from core.users where id = ${uid}`;
  const hint = self || n?.hidden ? null : Array.from((n?.name ?? '').trim().toUpperCase())[0] ?? null;
  if (!self && (await d.sql`select 1 from core.user_blocks where blocker = ${t0.owner_id} and blocked = ${uid}`).length > 0) throw new ApiError(403, 'BLOCKED');
  const u0 = await usage(d, uid, treeId);   // the limit is re-checked under the lock below; this only reads Pro
  return d.sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`letters:${uid}`}, 7))`;   // two parallel sends cannot both take the last slot
    const [c] = await tx<{ total: number; tree: number }[]>`
      with z as (select coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent') as tz),
           b as (select (date_trunc('day', now() at time zone tz) at time zone tz) as s from z)
      select count(*)::int + (select count(*)::int from core.link_letters k, b where k.author_id = ${uid} and k.created_at >= b.s) as total, count(*) filter (where l.tree_id = ${treeId}::uuid)::int as tree from core.letters l, b where l.author_id = ${uid} and l.created_at >= b.s`;
    if (c!.total >= u0.limit) throw new ApiError(429, 'LETTER_LIMIT_DAY');
    if (c!.tree >= LETTER_LIMITS.perTree) throw new ApiError(429, 'LETTER_LIMIT_TREE');
    const [row] = self
      ? await tx<{ id: number; created_at: Date; opens_at: Date }[]>`
          insert into core.letters (tree_id, author_id, body, hint_letter, self_letter, opens_at)
          values (${treeId}, ${uid}, ${body}, null, true,
                  core.next_new_year(coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent'), core.next_new_year(coalesce((select timezone from core.users where id = ${uid}), 'Asia/Tashkent'), now())))
          returning id, created_at, opens_at`
      : await tx<{ id: number; created_at: Date; opens_at: Date }[]>`
          insert into core.letters (tree_id, author_id, body, hint_letter) values (${treeId}, ${uid}, ${body}, ${hint}) returning id, created_at, opens_at`;
    // M3: one push per letter for the owner; it never carries the body or the author (the bot adds only the first letter of the hint)
    if (!self) await tx`select core.enqueue_notification(${t0.owner_id}, 'letter_received', ${tx.json({ hint, treeId } as never)}, ${`letter:${row!.id}`}, false)`;
    return { id: row!.id, createdAt: row!.created_at, opensAt: row!.opens_at, self, remaining: Math.max(0, u0.limit - c!.total - 1), treeRemaining: Math.max(0, LETTER_LIMITS.perTree - c!.tree - 1) };
  });
}

/** The owner's box (ARCHA.19 + 63): the body only from the moment the letter is open (SQL clock), early words are computed here. */
export async function inbox(d: Deps, uid: number) {
  const [t0] = await d.sql<{ id: string | null }[]>`select core.current_tree(${uid}) as id`;
  if (!t0?.id) throw new ApiError(404, 'NOT_FOUND');
  const rows = await d.sql<{ id: number; tree_id: string; tree_title: string; hint_letter: string | null; created_at: Date; opens_at: Date; opened: boolean; self_letter: boolean; early: boolean; body: string | null; src: string | null; author_name: string | null; name_hidden: boolean | null; blocked: boolean }[]>`
    select l.id, l.tree_id, t.title as tree_title, l.hint_letter, l.created_at, l.opens_at, l.self_letter, core.letter_is_open(l.id) as opened,
           exists (select 1 from core.letter_unlocks k where k.letter_id = l.id) as early,
           case when core.letter_is_open(l.id) then l.body end as body,
           case when not core.letter_is_open(l.id) and not l.self_letter then l.body end as src,
           case when core.letter_is_open(l.id) then coalesce(g.display_name, u.first_name) end as author_name, g.name_hidden,
           exists (select 1 from core.user_blocks b where b.blocker = ${uid} and b.blocked = l.author_id) as blocked
    from core.letters l
    join core.trees t on t.id = l.tree_id and t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null   -- one box for all of the person's trees
    left join core.guesses g on g.tree_id = l.tree_id and g.guesser_id = l.author_id and g.deleted_at is null
    join core.users u on u.id = l.author_id
    where l.deleted_at is null
    order by l.created_at, l.id limit 500`;
  const anon = rows.some((r) => r.opened && r.name_hidden) ? await anonLabel(d.sql, uid) : '';
  const now = d.now();
  return {
    letters: rows.map((r) =>
      r.opened
        ? { id: r.id, treeId: r.tree_id, treeTitle: r.tree_title, opened: true, body: r.body, authorName: r.self_letter ? null : r.name_hidden ? anon : r.author_name, hintLetter: r.hint_letter, createdAt: r.created_at, self: r.self_letter, blocked: r.blocked }
        : { id: r.id, treeId: r.tree_id, treeTitle: r.tree_title, opened: false, hintLetter: r.name_hidden ? null : r.hint_letter, hintWords: r.name_hidden ? [] : hintWords(r.src ?? '', r.id, r.created_at, now), createdAt: r.created_at, opensAt: r.opens_at, self: r.self_letter, blocked: r.blocked },
    ),
  };
}

/** M6: what the person wrote. The author reads their own text; the recipient's name is null for a hidden name and for a letter to oneself. */
export async function sent(d: Deps, uid: number) {
  const rows = await d.sql<{ id: number; tree_id: string; body: string; created_at: Date; opens_at: Date; self_letter: boolean; opened: boolean; early: boolean; name: string | null }[]>`
    select l.id, l.tree_id, l.body, l.created_at, l.opens_at, l.self_letter, core.letter_is_open(l.id) as opened,
           exists (select 1 from core.letter_unlocks k where k.letter_id = l.id) as early,
           case when coalesce(us.show_name_publicly, true) and not l.self_letter then o.first_name end as name
    from core.letters l join core.trees t on t.id = l.tree_id join core.users o on o.id = t.owner_id left join core.user_settings us on us.user_id = t.owner_id
    where l.author_id = ${uid} and l.deleted_at is null order by l.created_at desc, l.id desc limit 100`;
  return {
    letters: rows.map((r) => ({
      id: r.id, treeId: r.tree_id, recipientName: r.name, self: r.self_letter, body: r.body, createdAt: r.created_at, opensAt: r.opens_at,
      status: r.opened ? 'opened' : 'sealed', openedByOwner: r.early, canDelete: !r.opened && !r.self_letter,
    })),
  };
}

type State = 'none' | 'waiting' | 'openingDay' | 'opened';
/** M2: everything the chat status message needs, in one call. The owner's own tree; hasTree=false when there is none yet. */
export async function status(d: Deps, uid: number) {
  const [t0] = await d.sql<{ id: string; tz: string }[]>`
    select t.id, coalesce(u.timezone, 'Asia/Tashkent') as tz from core.trees t join core.users u on u.id = t.owner_id where t.id = core.current_tree(${uid})`;
  const lim = await usage(d, uid, null);
  if (!t0) return { hasTree: false, state: 'none' as State, total: 0, opened: 0, closed: 0, treeId: null, opensAt: null, selfOpensAt: null, latestHint: null, limits: limitsOf(lim) };
  const [c] = await d.sql<{ total: number; opened: number; today: number; next: Date; self_opens: Date; first_closed: Date | null }[]>`
    select count(*)::int as total,
           count(*) filter (where core.letter_is_open(l.id))::int as opened,
           count(*) filter (where l.opens_at <= now() and l.opens_at > now() - interval '24 hours' and not l.self_letter)::int as today,
           core.next_new_year(${t0.tz}, now()) as next, core.next_new_year(${t0.tz}, core.next_new_year(${t0.tz}, now())) as self_opens,
           min(l.opens_at) filter (where not core.letter_is_open(l.id) and not l.self_letter) as first_closed
    from core.letters l join core.trees t on t.id = l.tree_id and t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null where l.deleted_at is null`;
  const [h] = await d.sql<{ id: number; hint_letter: string | null; created_at: Date; src: string | null; name_hidden: boolean | null }[]>`
    select l.id, l.hint_letter, l.created_at, case when not l.self_letter then l.body end as src, g.name_hidden from core.letters l join core.trees t on t.id = l.tree_id and t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null
    left join core.guesses g on g.tree_id = l.tree_id and g.guesser_id = l.author_id and g.deleted_at is null
    where l.deleted_at is null and not core.letter_is_open(l.id) and not l.self_letter order by l.created_at desc, l.id desc limit 1`;
  const state: State = c!.total === 0 ? 'none' : c!.today > 0 ? 'openingDay' : c!.opened > 0 ? 'opened' : 'waiting';
  return {
    hasTree: true, state, total: c!.total, opened: c!.opened, closed: c!.total - c!.opened, treeId: t0.id,
    opensAt: (c!.first_closed ?? c!.next).toISOString(), selfOpensAt: c!.self_opens.toISOString(),
    latestHint: h ? { letter: h.name_hidden ? null : h.hint_letter, words: h.name_hidden ? [] : hintWords(h.src ?? '', h.id, h.created_at, d.now()) } : null,
    limits: limitsOf(lim),
  };
}
const limitsOf = (u: Usage) => ({ dailyLimit: u.limit, usedToday: u.total, remaining: Math.max(0, u.limit - u.total), perTree: u.perTree, resetsAt: u.resetsAt, pro: u.pro });

/** M4: who the chat offers under "Kimga yozamiz?": people who played with the person in either direction, newest first, and the person themselves. */
export async function targets(d: Deps, uid: number) {
  const rows = await d.sql<{ tree_id: string; name: string | null; at: Date }[]>`
    select x.tree_id, x.name, max(x.at) as at from (
      select core.current_tree(t.owner_id) as tree_id, case when coalesce(us.show_name_publicly, true) then u.first_name end as name, g.created_at as at
        from core.guesses g join core.trees t on t.id = g.tree_id and t.kind = 'personal' and t.deleted_at is null
        join core.users u on u.id = t.owner_id and u.deleted_at is null left join core.user_settings us on us.user_id = t.owner_id
       where g.guesser_id = ${uid} and g.deleted_at is null and t.owner_id <> ${uid}
      union all
      select t2.id, case when coalesce(us.show_name_publicly, true) then u.first_name end, g.created_at
        from core.guesses g join core.trees t on t.id = g.tree_id and t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null
        join core.users u on u.id = g.guesser_id and u.deleted_at is null left join core.user_settings us on us.user_id = g.guesser_id
        join core.trees t2 on t2.id = core.current_tree(g.guesser_id)
       where g.deleted_at is null and g.guesser_id <> ${uid}
    ) x
    where not exists (select 1 from core.user_blocks b join core.trees tt on tt.id = x.tree_id where b.blocker = tt.owner_id and b.blocked = ${uid})
    group by x.tree_id, x.name order by max(x.at) desc limit 8`;
  const [own] = await d.sql<{ id: string | null }[]>`select core.current_tree(${uid}) as id`;
  return { targets: rows.map((r) => ({ treeId: r.tree_id, name: r.name })), ownTreeId: own?.id ?? null };
}

async function myLetter(d: Deps, uid: number, id: number) {
  const [l] = await d.sql<{ owner_id: number; author_id: number; open: boolean; self_letter: boolean }[]>`
    select t.owner_id, l.author_id, core.letter_is_open(l.id) as open, l.self_letter
    from core.letters l join core.trees t on t.id = l.tree_id where l.id = ${id} and l.deleted_at is null and t.deleted_at is null`;
  if (!l) throw new ApiError(404, 'NOT_FOUND');
  if (l.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
  return l;
}

/** M9: opens one letter before its date for points (ARCHA.19); the ledger charges at its own price, the key makes a retry free. */
export async function unlockOne(d: Deps, uid: number, id: number) {
  const l = await myLetter(d, uid, id);
  if (l.self_letter) throw new ApiError(409, 'SELF_SEALED');
  if (l.open) return { opened: true, charged: 0 };
  const spent = await spendPoints(d, { userId: uid, itemId: 'letter_unlock', idempotencyKey: `unlock:${uid}:${id}`, ref: `letter:${id}` });
  // the charge is idempotent on the key: if this insert fails, the next try sees a duplicate spend and finishes the unlock without charging again
  await d.sql`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (${id}, ${uid}, ${`unlock:${uid}:${id}`}) on conflict do nothing`;
  return { opened: true, charged: spent.charged, balance: spent.balance };
}

/** M9: opens every closed letter in the box for one price (10 points). The key names the newest letter covered, so a later letter is a new purchase. */
export async function unlockAll(d: Deps, uid: number) {
  const ids = await closedIds(d, uid);
  if (ids.length === 0) throw new ApiError(409, 'NOTHING_TO_OPEN');
  const maxId = Math.max(...ids);
  const key = `unlockall:${uid}:${maxId}`;
  const spent = await spendPoints(d, { userId: uid, itemId: 'letters_unlock_all', idempotencyKey: key, ref: `box:${uid}:${maxId}` });
  await d.sql`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) select x, ${uid}, ${key} from unnest(${ids}::bigint[]) as x on conflict do nothing`;
  return { opened: ids.length, charged: spent.charged, balance: spent.balance };
}

async function closedIds(d: Deps, uid: number): Promise<number[]> {
  const rows = await d.sql<{ id: number }[]>`
    select l.id from core.letters l join core.trees t on t.id = l.tree_id
    where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null and l.deleted_at is null and not l.self_letter and not core.letter_is_open(l.id) order by l.id`;
  return rows.map((r) => r.id);
}

async function spendPoints(d: Deps, req: { userId: number; itemId: string; idempotencyKey: string; ref: string }) {
  try {
    return await d.ledger.spend(req);
  } catch (e) { if (e instanceof ApiError) throw e;
    if (e instanceof LedgerError && e.code === 'INSUFFICIENT_POINTS') throw new ApiError(409, 'INSUFFICIENT_POINTS');
    throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
  }
}

/** M9: a Stars invoice (XTR) for one closed letter, or the whole box. The ledger decides the price. */
export async function earlyInvoice(d: Deps, uid: number, letterId: number | null) {
  const all = letterId === null;
  if (letterId !== null) {
    const l = await myLetter(d, uid, letterId);
    if (l.self_letter) throw new ApiError(409, 'SELF_SEALED');
    if (l.open) throw new ApiError(409, 'ALREADY_OPEN');
  } else if ((await closedIds(d, uid)).length === 0) throw new ApiError(409, 'NOTHING_TO_OPEN');
  const [me] = await d.sql<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
  const lang = (LANGS as readonly string[]).includes(me?.language_code ?? '') ? (me!.language_code as (typeof LANGS)[number]) : 'uz';
  try {
    const inv = await d.ledger.createInvoice({ userId: uid, itemId: all ? 'letters_unlock_all_stars' : 'letter_unlock_stars', lang, ownerId: uid, ...(letterId !== null ? { letterId } : {}) });
    return { invoiceId: inv.invoiceId, link: inv.link, stars: inv.stars, expiresAt: inv.expiresAt };
  } catch (e) { if (e instanceof ApiError) throw e;
    if (e instanceof LedgerError && e.code === 'TOO_MANY_OPEN_INVOICES') throw new ApiError(429, 'TOO_MANY_OPEN_INVOICES');
    throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
  }
}

/** M4: the owner stops one author from writing to them again (the letter and its author stay where they are; the author gets 403 BLOCKED). */
export async function block(d: Deps, uid: number, letterId: number, on: boolean) {
  const [l] = await d.sql<{ author_id: number }[]>`
    select l.author_id from core.letters l join core.trees t on t.id = l.tree_id where l.id = ${letterId} and t.owner_id = ${uid} and l.deleted_at is null`;
  if (!l) throw new ApiError(404, 'NOT_FOUND');
  if (l.author_id === uid) throw new ApiError(409, 'OWN_LETTER');
  if (on) await d.sql`insert into core.user_blocks(blocker, blocked) values (${uid}, ${l.author_id}) on conflict do nothing`;
  else await d.sql`delete from core.user_blocks where blocker = ${uid} and blocked = ${l.author_id}`;
  return { blocked: on };
}

/**
 * M6: the author takes back a letter that is still closed; a letter to oneself is sealed and stays. The owner of the box may remove any letter in it
 * (as before, ARCHA.19). Deleting never gives the day's slot back: the count includes deleted letters.
 */
export async function assertDeletable(d: Pick<Deps, 'sql'>, uid: number, id: number): Promise<void> {
  const [l] = await d.sql<{ author_id: number; owner_id: number; open: boolean; self_letter: boolean }[]>`
    select l.author_id, t.owner_id, core.letter_is_open(l.id) as open, l.self_letter from core.letters l join core.trees t on t.id = l.tree_id where l.id = ${id}`;
  if (!l) return;   // the database function answers 404
  if (l.self_letter) throw new ApiError(409, 'SELF_SEALED');
  if (l.author_id === uid && l.owner_id !== uid && l.open) throw new ApiError(409, 'ALREADY_OPEN');
}
export async function remove(d: Deps, uid: number, id: number) {
  await assertDeletable(d, uid, id);
  const [r] = await dbCall(() => d.sql<{ ok: boolean }[]>`select core.soft_delete('letter', ${String(id)}, ${uid}) as ok`);
  return { deleted: r!.ok };
}
