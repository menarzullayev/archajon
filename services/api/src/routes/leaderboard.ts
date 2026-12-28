import type { Hono } from 'hono';
import { z } from 'zod';
import { REGIONS, type Region } from '@archajon/shared';
import { MAX_LIST_LIMIT, anonLabel } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { parseQuery, treeIdParam, type AppEnv, type Deps } from '../http.ts';

export const LimitQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(MAX_LIST_LIMIT),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
/** Ornaments: `cursor` (the `nextCursor` of the previous page) replaces `offset`: it has no depth limit and stays correct while new guesses arrive. */
export const OrnamentsQuery = LimitQuery.extend({ cursor: z.string().max(200).optional() })
  .refine((q) => q.cursor === undefined || !('offset' in q && q.offset !== 0));
const Cursor = z.tuple([z.number().int().min(0), z.string().regex(/^[0-9][0-9 :.+TZ-]{9,39}$/), z.number().int().positive(), z.number().int().min(0)]);
const encodeCursor = (score: number, ts: string, id: number, slot: number) => Buffer.from(JSON.stringify([score, ts, id, slot])).toString('base64url');
function decodeCursor(raw: string): z.infer<typeof Cursor> {
  try { return Cursor.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))); } catch { throw new ApiError(400, 'INVALID_QUERY'); }
}
export const BOARD_CATEGORIES = ['friends', 'gifts', 'points', 'region'] as const;
export const BOARD_PERIODS = ['today', 'week', 'all'] as const;
/** Old clients send `scope` alone (unchanged answer). New clients send `category` and/or `period` (default points / all); never both kinds.
 *  `region` (owner decision 38, the night globe): the region board of another region; only with category=region, default the caller's own region. */
export const BoardQuery = z.object({
  scope: z.enum(['day', 'region', 'friends']).optional(), category: z.enum(BOARD_CATEGORIES).optional(), period: z.enum(BOARD_PERIODS).optional(), region: z.enum(REGIONS).optional(), limit: LimitQuery.shape.limit,
}).refine((q) => (q.scope !== undefined ? q.category === undefined && q.period === undefined : q.category !== undefined || q.period !== undefined))
  .refine((q) => q.region === undefined || q.category === 'region');

interface Row { id: string; title: string; level: string; owner_name: string; owner_id: number; guess_count: number; rank?: number; answered?: boolean }
type Category = (typeof BOARD_CATEGORIES)[number];
type Period = (typeof BOARD_PERIODS)[number];
export interface Place { region: Region; trees: number; score: number }
const PLACES_TTL_MS = 60_000;
/** The places aggregate per database handle (a test that changes the data calls forgetPlaces). */
const placesCache = new WeakMap<object, { at: number; places: Place[] }>();
export function forgetPlaces(sql: object): void { placesCache.delete(sql); }

export function registerLeaderboard(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/trees/:id/ornaments', async (c) => {
    const id = treeIdParam(c);
    const q = parseQuery(c, OrnamentsQuery);
    const cur = q.cursor === undefined ? null : decodeCursor(q.cursor);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // served by guesses_tree_score_idx (tree_id, score desc, created_at); one row more than asked tells whether a next page exists
    const rows = await sql<{ id: number; display_name: string; name_hidden: boolean; score: number; created_at: Date; ts: string }[]>`
      select id, display_name, name_hidden, score::int as score, created_at, created_at::text as ts from core.guesses
      where tree_id = ${id} and deleted_at is null and (core.synthetic_visible() or guesser_id < 9000000000000)
        and (${cur === null} or score < ${cur?.[0] ?? 0} or (score = ${cur?.[0] ?? 0} and (created_at, id) > (${cur?.[1] ?? '1970-01-01'}::timestamptz, ${cur?.[2] ?? 0})))
      order by score desc, created_at, id limit ${q.limit + 1} offset ${cur === null ? q.offset : 0}`;
    const page = rows.slice(0, q.limit);
    const first = cur === null ? q.offset : cur[3] + 1;
    const last = page[page.length - 1];
    const anon = page.some((r) => r.name_hidden) ? await anonLabel(sql, c.get('userId')) : '';
    return c.json({
      ornaments: page.map((r, i) => ({ ...(t.owner_id === c.get('userId') ? { id: r.id } : {}), displayName: r.name_hidden ? anon : r.display_name, hidden: r.name_hidden, score: r.score, slot: first + i, createdAt: r.created_at })),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.score, last.ts, last.id, first + page.length - 1) : null,
    });
  });

  /**
   * Ranks personal trees by number of guesses received:
   *   day     = guesses in the last 24 h, all users
   *   region  = all-time guesses, trees whose owner has the caller's region
   *   friends = all-time guesses, trees of the caller, of people who guessed the caller's tree or whose tree the caller guessed,
   *             and of the caller's referral neighbours (referrer / referred)
   */
  /**
   * 0036: `category` x `period` boards. Score: points = guesses received, gifts = gifts received + sent (refunded ones do not count), region = points inside the
   * caller's region (or the `region` param), friends = points among the friends above. Only alive 'link' personal trees with a score above 0 are ranked. Equal scores share one rank
   * (1, 2, 2, 4); inside a tie the older tree is listed first, then the smaller id. today = 24 h, week = 7 days. `me` is the caller's own place, also outside
   * the listed top; its rank is null when the caller is not in the board shown (a region board of another region). Lists come from core.board_rank (5-minute cache); the own rank is 1 + the trees with a higher score in core.board_hist.
   */
  async function periodBoard(uid: number, category: Category, period: Period, limit: number, pick?: Region) {
    const since = sql`(case ${period}::text when 'today' then now() - interval '1 day' when 'week' then now() - interval '7 days' else '-infinity'::timestamptz end)`;
    let region = '';
    let ownRegion: string | null = null;
    if (category === 'region') {
      ownRegion = (await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`)[0]?.region ?? null;
      region = pick ?? ownRegion ?? '';
      if (!region) throw new ApiError(409, 'REGION_REQUIRED');
    }
    const inBoard = category !== 'region' || region === ownRegion;
    // idea 43: people are ranked, not trees. The own row is shown with the most-answered listed tree (else the current one), the score is distinct friends over all listed trees
    const [mine] = await sql<{ id: string; title: string; listed: boolean }[]>`
      select id, title, visibility = 'link' as listed from core.trees where owner_id = ${uid} and kind = 'personal' and deleted_at is null
      order by (visibility = 'link') desc, real_guess_count desc, (id = core.current_tree(${uid})) desc, created_at, id limit 1`;
    const listed = mine?.listed === true;
    const score = !mine || !listed ? 0 : category === 'gifts'
      ? (await sql<{ n: number }[]>`select (
          (select count(*) from core.tree_gifts g join core.trees t on t.id = g.tree_id where t.owner_id = ${uid} and t.kind = 'personal' and g.deleted_at is null and g.created_at >= ${since})
          + (select count(*) from core.tree_gifts g where g.sender_id = ${uid} and g.deleted_at is null and g.created_at >= ${since}))::int as n`)[0]!.n
      : (await sql<{ n: number }[]>`
          select count(distinct g.guesser_id)::int as n from core.trees t join core.guesses g on g.tree_id = t.id and g.deleted_at is null and g.created_at >= ${since}
          where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and (core.synthetic_visible() or g.guesser_id < 9000000000000)`)[0]!.n;
    let rows: Row[];
    let computedAt: Date | null = null;
    let rank: number | null = null;
    if (category === 'friends') {
      const all = await sql<(Row & { rn: number })[]>`
        select x.*, s.title, s.level from (
          select (array_agg(t.id order by t.real_guess_count desc, t.created_at, t.id))[1] as id, u.first_name as owner_name, t.owner_id, count(distinct g.guesser_id)::int as guess_count,
                 rank() over (order by count(distinct g.guesser_id) desc)::int as rank, row_number() over (order by count(distinct g.guesser_id) desc, min(t.created_at), t.owner_id)::int as rn
          from core.trees t join core.users u on u.id = t.owner_id join core.guesses g on g.tree_id = t.id and g.deleted_at is null and g.created_at >= ${since} and (core.synthetic_visible() or g.guesser_id < 9000000000000)
          where t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and t.owner_id in (
            select g1.guesser_id from core.guesses g1 join core.trees m on m.id = g1.tree_id where m.owner_id = ${uid} and g1.deleted_at is null and m.deleted_at is null
            union select m2.owner_id from core.guesses g2 join core.trees m2 on m2.id = g2.tree_id where g2.guesser_id = ${uid} and g2.deleted_at is null and m2.deleted_at is null
            union select referrer_id from core.users where id = ${uid} and referrer_id is not null
            union select id from core.users where referrer_id = ${uid}
            union select ${uid}::bigint)
          group by t.owner_id, u.id) x join core.trees s on s.id = x.id
        where x.rn <= ${limit} or x.owner_id = ${uid} order by x.rn`;
      rows = all.filter((r) => r.rn <= limit);
      rank = all.find((r) => r.owner_id === uid)?.rank ?? null;
    } else {
      // the last cache is served even when the refresh is late (computedAt says how old); only an empty board falls back to the live scores
      const cached = await sql<(Row & { computed_at: Date })[]>`
        select b.rank, t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, b.score as guess_count, b.computed_at
        from core.board_rank b join core.trees t on t.id = b.tree_id and t.deleted_at is null and t.visibility = 'link' join core.users u on u.id = t.owner_id
        where b.category = ${category} and b.period = ${period} and b.scope_value = ${region}
        order by b.pos limit ${limit}`;
      if (cached.length > 0) {
        rows = cached; computedAt = cached[0]!.computed_at;
        if (score > 0 && inBoard) rank = (await sql<{ r: number }[]>`select (1 + coalesce(sum(n) filter (where score > ${score}), 0))::int as r from core.board_hist where category = ${category} and period = ${period} and scope_value = ${region}`)[0]!.r;
      } else {
        rows = await sql<Row[]>`
          select rank() over (order by x.score desc)::int as rank, t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, x.score as guess_count
          from core.board_scores(${since}) x join core.trees t on t.id = x.tree_id join core.users u on u.id = x.owner_id
          where x.category = ${category} and x.scope_value = ${region} and x.tree_id = core.effective_tree(x.tree_id) order by x.score desc, x.tree_created, x.tree_id limit ${limit}`;
        if (score > 0 && inBoard) rank = (await sql<{ r: number }[]>`select (1 + count(*))::int as r from core.board_scores(${since}) x where x.category = ${category} and x.scope_value = ${region} and x.tree_id = core.effective_tree(x.tree_id) and x.score > ${score}`)[0]!.r;
      }
    }
    return {
      category, period, computedAt,
      me: { rank: score > 0 ? rank : null, score, treeId: mine?.id ?? null, title: mine?.title ?? null, listed },
      entries: rows.map((r) => ({ rank: r.rank!, treeId: r.id, title: r.title, level: r.level, ownerName: r.owner_name, guessCount: r.guess_count, isMe: r.owner_id === uid })),
    };
  }

  /**
   * Night globe (owner decision 38): per region the ranked trees (alive, 'link', personal, score above 0) and their points score. Only region codes, counts and
   * sums leave the server: no names, no trees, no exact place. The aggregate is the same for everybody, so it is kept PLACES_TTL_MS in this process (per database
   * handle); the caller's own region is read live (`me`).
   */
  app.get('/v1/leaderboard/places', async (c) => {
    const uid = c.get('userId');
    const hit = placesCache.get(sql);
    let places: Place[];
    if (hit && Date.now() - hit.at < PLACES_TTL_MS) places = hit.places;
    else {
      places = (await sql<{ region: string; trees: number; score: number }[]>`
        select u.region, count(*)::int as trees, sum(x.score)::int as score
        from core.person_points x   -- one point on the map per person (idea 43), load-test people left out
        join core.users u on u.id = x.owner_id
        where u.region is not null
        group by u.region order by trees desc, u.region`).filter((r): r is Place => (REGIONS as readonly string[]).includes(r.region));
      placesCache.set(sql, { at: Date.now(), places });
    }
    const [me] = await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`;
    return c.json({ places, me: { region: me?.region ?? null } });
  });

  app.get('/v1/leaderboard', async (c) => {
    const uid = c.get('userId');
    const q = parseQuery(c, BoardQuery);
    if (q.scope === undefined) return c.json(await periodBoard(uid, q.category ?? 'points', q.period ?? 'all', q.limit, q.region));
    let rows: Row[] = [];
    let computedAt: Date | null = null;
    // 0015: day/region boards are recomputed every 5 minutes (core.refresh_leaderboard). Only ids and counts are cached; names, titles and
    // deletions are read live. The last cache is served even when the refresh is late (computedAt says how old); an empty board falls back to the live query below.
    if (q.scope !== 'friends') {
      const region = q.scope === 'region' ? (await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`)[0]?.region ?? null : '';
      if (q.scope === 'region' && !region) throw new ApiError(409, 'REGION_REQUIRED');
      const cached = await sql<(Row & { computed_at: Date })[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, lc.guess_count::int as guess_count, lc.computed_at
        from core.leaderboard_cache lc join core.trees t on t.id = lc.tree_id and t.deleted_at is null and t.visibility = 'link' join core.users u on u.id = t.owner_id
        where lc.scope = ${q.scope} and lc.scope_value = ${region ?? ''} and lc.tree_id = core.effective_tree(lc.tree_id)
        order by lc.rank limit ${q.limit}`;
      if (cached.length > 0) { rows = cached; computedAt = cached[0]!.computed_at; }
    }
    if (rows.length > 0) {
      // served from the cache
    } else if (q.scope === 'day') {
      rows = await sql<Row[]>`
        select t.id, t.title, t.level, u.first_name as owner_name, t.owner_id, x.score as guess_count
        from core.board_scores(now() - interval '1 day') x join core.trees t on t.id = x.tree_id join core.users u on u.id = x.owner_id
        where x.category = 'points' order by x.score desc, x.tree_created, x.tree_id limit ${q.limit}`;
    } else if (q.scope === 'region') {
      const [me] = await sql<{ region: string | null }[]>`select region from core.users where id = ${uid}`;
      if (!me?.region) throw new ApiError(409, 'REGION_REQUIRED');
      // nobody in the region is ranked yet: the people with a tree are listed anyway, with 0
      rows = await sql<Row[]>`
        select x.id, s.title, s.level, x.owner_name, x.owner_id, x.guess_count from (
          select (array_agg(t.id order by t.real_guess_count desc, t.created_at, t.id))[1] as id, u.first_name as owner_name, t.owner_id, min(t.created_at) as since, count(distinct g.guesser_id)::int as guess_count
          from core.users u join core.trees t on t.owner_id = u.id and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link'
          left join core.guesses g on g.tree_id = t.id and g.deleted_at is null and (core.synthetic_visible() or g.guesser_id < 9000000000000)
          where u.region = ${me.region} and (core.synthetic_visible() or u.id < 9000000000000)
          group by t.owner_id, u.id) x join core.trees s on s.id = x.id
        order by x.guess_count desc, x.since, x.owner_id limit ${q.limit}`;
    } else {
      rows = await sql<Row[]>`
        select x.id, s.title, s.level, x.owner_name, x.owner_id, x.guess_count, x.answered from (
        select (array_agg(t.id order by t.real_guess_count desc, t.created_at, t.id))[1] as id, u.first_name as owner_name, t.owner_id, min(t.created_at) as since, count(distinct g.guesser_id)::int as guess_count,
          coalesce(bool_or(g.guesser_id = ${uid}), false) as answered
        from core.trees t join core.users u on u.id = t.owner_id
        left join core.guesses g on g.tree_id = t.id and g.deleted_at is null
        where t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' and t.owner_id in (
          select g1.guesser_id from core.guesses g1 join core.trees m on m.id = g1.tree_id where m.owner_id = ${uid} and g1.deleted_at is null and m.deleted_at is null
          union select m2.owner_id from core.guesses g2 join core.trees m2 on m2.id = g2.tree_id where g2.guesser_id = ${uid} and g2.deleted_at is null and m2.deleted_at is null
          union select referrer_id from core.users where id = ${uid} and referrer_id is not null
          union select id from core.users where referrer_id = ${uid}
          union select ${uid}::bigint)
        group by t.owner_id, u.id) x join core.trees s on s.id = x.id
        order by x.guess_count desc, x.since, x.owner_id limit ${q.limit}`;
    }
    return c.json({
      scope: q.scope,
      computedAt,
      entries: rows.map((r, i) => ({ rank: i + 1, treeId: r.id, title: r.title, level: r.level, ownerName: r.owner_name, guessCount: r.guess_count, isMe: r.owner_id === uid, ...(q.scope === 'friends' ? { answered: r.answered === true } : {}) })),
    });
  });
}
