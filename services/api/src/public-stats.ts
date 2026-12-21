import { LOAD_TEST_MIN_USER_ID } from '@archajon/shared';
import type { Sql } from './db.ts';

/** The numbers shown to people before they have a tree: the landing page, the first Mini App screen. The same rules as the bot's /start (ARCHA.57 G2, G3). */
export const PLAYERS_MIN_SHOWN = 1000;
export const PLAYERS_CACHE_MS = 5 * 60_000;
export const COUNTDOWN_MAX_DAYS = 45;
const DAY_MS = 86_400_000;

/** Whole days to 1 January in Tashkent (UTC+5, no DST); null outside the 2..45 day window (from 45 days out up to 30 December). */
export function daysToNewYear(nowMs: number): number | null {
  const local = new Date(nowMs + 5 * 3_600_000);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const days = Math.round((Date.UTC(local.getUTCFullYear() + 1, 0, 1) - today) / DAY_MS);
  return days >= 2 && days <= COUNTDOWN_MAX_DAYS ? days : null;
}

/** Real players = people with a personal tree (not deleted). The synthetic people of the load test are not players: this number is shown to the public. */
export async function countPlayers(sql: Sql): Promise<number> {
  const [r] = await sql<{ n: number }[]>`select count(distinct owner_id)::int as n from core.trees where kind = 'personal' and deleted_at is null and owner_id < ${LOAD_TEST_MIN_USER_ID}`;
  return r!.n;
}
/** countPlayers, cached; a failed read keeps the last number (null until there is one); a clock that went backwards counts as expired. */
export function playersReader(sql: Sql, now: () => number, ttlMs = PLAYERS_CACHE_MS): () => Promise<number | null> {
  let players: number | null = null;
  let readAt = -Infinity;
  return async () => {
    const age = now() - readAt;
    if (age >= 0 && age < ttlMs) return players;
    readAt = now();
    try {
      players = await countPlayers(sql);
    } catch { /* keep the last number */ }
    return players;
  };
}

/** The player count only when it is worth showing (above the threshold). */
export const shownPlayers = (n: number | null): number | null => (n !== null && n > PLAYERS_MIN_SHOWN ? n : null);
