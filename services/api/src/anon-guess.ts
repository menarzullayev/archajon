import { createHmac } from 'node:crypto';
import { ANON_GUESSES_PER_HOUR, anonRoundOver } from '@archajon/shared';
import { ApiError } from './errors.ts';
import type { Sql } from './db.ts';

/** HMAC(pepper, chat, user): the only trace of an author. Used to post, to check a guess and to reveal; never shown as is. */
export const authorHashOf = (pepper: string, chatId: number, userId: number): string =>
  createHmac('sha256', pepper).update(`anon:${chatId}:${userId}`).digest('hex');

/**
 * Kim bu? (B2). Rules, in the order they are checked:
 * - only a member of the group (the route checks that) reads or guesses;
 * - one guess per person per secret, and the guess is final (the table's primary key);
 * - the author cannot guess their own secret (checked by hash, so nothing about the author is shown);
 * - the guessed person must be a member of the group now;
 * - a round is open for SECRET_ROUND_HOURS after the post; after it no guess is taken;
 * - the guesser learns only whether THEIR guess was right, at once; nobody learns the author before the round is over;
 * - when the round is over the author is shown to the group (the member whose hash matches), and each person who guessed right is told once (outbox).
 * The author is never stored: only HMAC(pepper, chat, user), so this module can compare but never look up "who wrote it" before the round is over.
 */
export type Member = { id: number; name: string };

/** the group's current members, newest joiners last; names only, never a hash */
export async function members(sql: Sql, chatId: number): Promise<Member[]> {
  // core.is_member is the one definition of "a member now" (left, or not verified recently, is out)
  const rows = await sql<{ id: number; first_name: string }[]>`
    select u.id, u.first_name from core.group_members m join core.users u on u.id = m.user_id
     where m.chat_id = ${chatId} and core.is_member(m.chat_id, m.user_id) and u.deleted_at is null
     order by m.verified_at, u.id limit 300`;
  return rows.map((r) => ({ id: r.id, name: r.first_name }));
}

/** The one guess this person makes for this secret. Returns whether it was right. */
export async function guess(sql: Sql, pepper: string, chatId: number, secretId: string, guesser: number, guessed: number): Promise<{ correct: boolean }> {
  const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`kb:${guesser}`}, 3600, ${ANON_GUESSES_PER_HOUR}) as ok`;
  if (!lim!.ok) throw new ApiError(429, 'RATE_LIMITED');
  const [s] = await sql<{ author_hash: string; created_at: Date }[]>`
    select author_hash, created_at from core.anon_secrets where id = ${secretId} and chat_id = ${chatId} and state = 'open'`;
  if (!s) throw new ApiError(404, 'NOT_FOUND');
  if (anonRoundOver(s.created_at)) throw new ApiError(410, 'ROUND_OVER');
  if (authorHashOf(pepper, chatId, guesser) === s.author_hash) throw new ApiError(409, 'OWN_SECRET');
  const [m] = await sql<{ ok: boolean }[]>`select core.is_member(${chatId}, ${guessed}) as ok`;
  if (!m!.ok) throw new ApiError(422, 'GUESS_NOT_MEMBER');
  return sql.begin(async (tx) => {
    const ins = await tx`insert into core.anon_secret_guesses (secret_id, guesser_id, guessed_user_id) values (${secretId}, ${guesser}, ${guessed}) on conflict do nothing`;
    if (ins.count === 0) throw new ApiError(409, 'ALREADY_GUESSED');
    return { correct: authorHashOf(pepper, chatId, guessed) === s.author_hash };
  });
}

/** Who wrote a secret: the one current member whose hash matches. Null when nobody matches (the author has left, which is allowed to stay hidden). */
export async function authorOf(sql: Sql, pepper: string, chatId: number, authorHash: string): Promise<Member | null> {
  for (const m of await members(sql, chatId)) if (authorHashOf(pepper, chatId, m.id) === authorHash) return m;
  return null;
}

/** When a round is over: tell each person who guessed right, once. The dedupe key makes a second read a no-op. */
export async function notifyRevealed(sql: Sql, pepper: string, chatId: number, secretId: string, authorHash: string, authorName: string): Promise<void> {
  const rows = await sql<{ guesser_id: number; guessed_user_id: number }[]>`select guesser_id, guessed_user_id from core.anon_secret_guesses where secret_id = ${secretId}`;
  for (const r of rows) {
    if (authorHashOf(pepper, chatId, r.guessed_user_id) !== authorHash) continue;
    await sql`select core.enqueue_notification(${r.guesser_id}, 'secret_revealed', ${sql.json({ id: secretId, chatId, name: authorName } as never)}, ${`anon-revealed:${secretId}:${r.guesser_id}`}, true)`;
  }
}

export type RoundState = {
  guessCount: number;
  isMine: boolean;
  /** my own guess and whether it was right; null when I have not guessed */
  mine: { guessedUserId: number; correct: boolean } | null;
  closed: boolean;
  /** the author, only when the round is over */
  revealed: Member | null;
};

/** The round state of each secret in `ids` for the viewer. A round that is over reveals its author and tells the right guessers once. */
export async function roundState(sql: Sql, pepper: string, chatId: number, viewer: number, ids: string[]): Promise<Map<string, RoundState>> {
  const out = new Map<string, RoundState>();
  if (ids.length === 0) return out;
  const rows = await sql<{ id: string; author_hash: string; created_at: Date; guess_count: number; my_guess: number | null }[]>`
    select s.id, s.author_hash, s.created_at,
           (select count(*)::int from core.anon_secret_guesses g where g.secret_id = s.id) as guess_count,
           (select g.guessed_user_id from core.anon_secret_guesses g where g.secret_id = s.id and g.guesser_id = ${viewer}) as my_guess
      from core.anon_secrets s where s.id = any(${ids}::uuid[]) and s.chat_id = ${chatId}`;
  const cache = new Map<string, Member | null>();
  for (const r of rows) {
    const closed = anonRoundOver(r.created_at);
    let revealed: Member | null = null;
    if (closed) {
      if (!cache.has(r.author_hash)) cache.set(r.author_hash, await authorOf(sql, pepper, chatId, r.author_hash));
      revealed = cache.get(r.author_hash) ?? null;
      if (revealed) await notifyRevealed(sql, pepper, chatId, r.id, r.author_hash, revealed.name);
    }
    out.set(r.id, {
      guessCount: r.guess_count,
      isMine: authorHashOf(pepper, chatId, viewer) === r.author_hash,
      mine: r.my_guess === null ? null : { guessedUserId: r.my_guess, correct: authorHashOf(pepper, chatId, r.my_guess) === r.author_hash },
      closed,
      revealed,
    });
  }
  return out;
}
