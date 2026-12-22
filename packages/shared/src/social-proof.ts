// Idea 6: social proof on the tree-creation steps. Counts are of real people's tree choices (owner choices, never answers).
// Thresholds and rounding are the owner-facing promises: a number is shown only when it is big enough not to point at one person.

/** A per-option count is shown only from this many choices up. */
export const SOCIAL_MIN_COUNT = 10;
/** The ribbon: the leader needs at least this factor over the next option. */
export const SOCIAL_LEAD_FACTOR = 1.3;
/** Cached aggregates are reused this long (the counter may lag by a few minutes). */
export const SOCIAL_CACHE_MS = 5 * 60 * 1000;

/** Rounds down: to 10s below 1000, to 100s from 1000 up ("137" -> 130, "1234" -> 1200). */
export function roundDownCount(n: number): number {
  const v = Math.max(0, Math.floor(n));
  return v < 1000 ? Math.floor(v / 10) * 10 : Math.floor(v / 100) * 100;
}

/** "120+" for a per-option count, or null when the count is below the threshold. */
export function countLabel(n: number): string | null {
  if (!(n >= SOCIAL_MIN_COUNT)) return null;
  return `${roundDownCount(n)}+`;
}

/** The option that leads clearly: at least SOCIAL_MIN_COUNT choices and SOCIAL_LEAD_FACTOR times the next one. Ties and close races: null. */
export function leaderId(counts: Readonly<Record<string, number>>): string | null {
  const ranked = Object.entries(counts).filter(([, c]) => c >= SOCIAL_MIN_COUNT).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return null;
  const [top, second] = [ranked[0]!, ranked[1]];
  if (second && second[1] === top[1]) return null;
  if (second && top[1] < SOCIAL_LEAD_FACTOR * second[1]) return null;
  return top[0];
}

/** The live counter on the create start: rounded down to 10s; null until there is anything to show. */
export function counterLabel(n: number): string | null {
  const v = Math.floor(Math.max(0, n) / 10) * 10;
  return v >= SOCIAL_MIN_COUNT ? String(v) : null;
}

/** A cached async value: `get` runs `load` again only after `ttlMs` has passed since the last load. */
export function createCachedValue<T>(load: () => Promise<T>, ttlMs = SOCIAL_CACHE_MS, now: () => number = Date.now) {
  let entry: { at: number; value: T } | null = null;
  let inflight: Promise<T> | null = null;
  return {
    async get(): Promise<T> {
      if (entry && now() - entry.at < ttlMs) return entry.value;
      if (!inflight) {
        inflight = load().then((value) => { entry = { at: now(), value }; return value; }).finally(() => { inflight = null; });
      }
      return inflight;
    },
  };
}
