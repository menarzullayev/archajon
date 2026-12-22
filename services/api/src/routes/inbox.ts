import type { Hono } from 'hono';
import { z } from 'zod';
import { pickLang } from '@archajon/shared/i18n';
import { anonLabel } from '../domain.ts';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';

/** Decisions 98 and 100: the three push switches of "Bot xabarlari" (the settings the queue and the bot check; the transactional pushes are never muted). */
export const NotificationPrefs = z.union([
  z.strictObject({ friendAnswers: z.boolean() }),
  z.strictObject({ letters: z.boolean() }),
  z.strictObject({ reminders: z.boolean() }),
  z.strictObject({ friendAnswers: z.boolean(), letters: z.boolean() }),
  z.strictObject({ friendAnswers: z.boolean(), reminders: z.boolean() }),
  z.strictObject({ letters: z.boolean(), reminders: z.boolean() }),
  z.strictObject({ friendAnswers: z.boolean(), letters: z.boolean(), reminders: z.boolean() }),
  // idea 47: how friend answers arrive: each one (default), one digest at most every 3 hours, or none
  z.strictObject({ friendMode: z.enum(['each', 'digest', 'off']) }),
]);

interface FeedItem { id: string; kind: string; at: string; value: number | null; name: string | null; hidden: boolean | null; score: number | null; treeId: string | null; read: boolean; actionStatus: string }
interface Daily { day: string; gift: { claimable: boolean; points: number }; tasks: { state: string }[] }

/** An item id from the feed: 'e<n>' (stored event) or 'n<n>' (app news). */
const ItemId = z.string().regex(/^[en][0-9]{1,18}$/);

/** The caller's rank on the all-time points board (null: no listed tree or no score yet). Same rule as GET /v1/leaderboard: 1 + trees with a higher score. */
async function allTimeRank(sql: Deps['sql'], uid: number): Promise<number | null> {
  const [mine] = await sql<{ n: number }[]>`
    select count(g.id)::int as n from core.trees t left join core.guesses g on g.tree_id = t.id and g.deleted_at is null
    where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null and t.visibility = 'link' group by t.id`;
  if (!mine || mine.n === 0) return null;
  const [r] = await sql<{ r: number | null }[]>`
    select case when count(*) = 0 then null else (1 + coalesce(sum(n) filter (where score > ${mine.n}), 0))::int end as r
    from core.board_hist where category = 'points' and period = 'all' and scope_value = ''`;
  return r?.r ?? null;
}

/** Owner decision 20 (2026-12-19): the notifications centre. Stored events (a friend guessed, a letter, a new tier, a better rank) and app news,
 *  plus the daily gift and finished tasks while they are waiting to be claimed. Hidden guessers keep their anonymous label. */
export function registerInbox(app: Hono<AppEnv>, { sql }: Deps): void {
  app.get('/v1/me/notifications', async (c) => {
    const uid = c.get('userId');
    await dbCall(async () => sql`select core.inbox_note_rank(${uid}, ${await allTimeRank(sql, uid)})`);
    // today's rewards become stored items (pending while claimable) before the feed is read
    const [d] = await dbCall(() => sql<{ s: Daily }[]>`select core.daily_state(${uid}) as s`);
    const ready = (d?.s.tasks ?? []).filter((t) => t.state === 'claimable').length;
    await dbCall(() => sql`select core.inbox_sync_rewards(${uid}, ${d!.s.day}::date, ${!!d!.s.gift.claimable}, ${ready > 0})`);
    const [f] = await dbCall(() => sql<{ s: { items: FeedItem[]; unread: number } }[]>`select core.inbox_feed(${uid}, 50) as s`);
    const feed = f!.s;
    const newsIds = feed.items.filter((i) => i.kind === 'news').map((i) => Number(i.id.slice(1)));
    const [u] = await sql<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
    const lang = pickLang(u?.language_code);
    const news = newsIds.length ? new Map((await sql<{ id: string; title: Record<string, string>; link: string | null }[]>`select * from core.inbox_news(${newsIds})`).map((n) => [`n${n.id}`, n])) : new Map();
    const anon = feed.items.some((i) => i.hidden) ? await anonLabel(sql, uid) : '';
    // idea 1: a friend's score is out of their tree's question count (10, or 8 on a quick tree)
    const guessed = [...new Set(feed.items.flatMap((i) => (i.kind === 'friend_guessed' && i.treeId ? [i.treeId] : [])))];
    const totals = guessed.length ? new Map((await sql<{ id: string; n: number }[]>`select tree_id as id, count(*)::int as n from core.tree_questions where tree_id = any(${guessed}::uuid[]) group by tree_id`).map((r) => [r.id, r.n])) : new Map<string, number>();
    const items = feed.items.flatMap((i): object[] => {
      const base = { id: i.id, kind: i.kind, at: i.at, read: i.read, actionStatus: i.actionStatus };
      if (i.kind === 'news') { const n = news.get(i.id); return n ? [{ ...base, title: n.title[lang] ?? n.title.uz!, link: n.link }] : []; }
      // a reward shows its amount from today's state: the gift's points, or how many tasks are ready
      if (i.kind === 'gift_ready') return [{ ...base, value: d!.s.gift.points ?? 0 }];
      if (i.kind === 'task_ready') return [{ ...base, value: ready }];
      return [{ ...base, ...(i.kind === 'friend_guessed' ? { name: i.hidden ? anon : i.name, score: i.score, total: totals.get(i.treeId ?? '') ?? 10 } : {}),
        ...(i.treeId ? { treeId: i.treeId } : {}), ...(i.value !== null ? { value: i.value } : {}) }];
    });
    return c.json({ items, unread: feed.unread });
  });

  // "Hammasini o'qilgan deb belgilash": every visible item
  app.post('/v1/me/notifications/read', async (c) => {
    await dbCall(() => sql`select core.inbox_mark_all(${c.get('userId')})`);
    return c.json({ ok: true });
  });

  // one item, when the person taps it. Another person's item (or an unknown one) is 404 and marks nothing.
  app.post('/v1/me/notifications/:id/read', async (c) => {
    const id = ItemId.safeParse(c.req.param('id'));
    if (!id.success) throw new ApiError(400, 'INVALID_ID');
    const [r] = await dbCall(() => sql<{ ok: boolean }[]>`select core.inbox_mark_one(${c.get('userId')}, ${id.data}) as ok`);
    if (!r?.ok) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ ok: true });
  });

  // decisions 98 and 100: read and change the three push switches. Defaults are on (no settings row = on).
  const readPrefs = async (uid: number) => {
    const [r] = await dbCall(() => sql<{ notify_guess: boolean; notify_letters: boolean; notify_reminders: boolean; guess_mode: 'each' | 'digest' | 'off' }[]>`
      select coalesce((select us.notify_guess from core.user_settings us where us.user_id = ${uid}), true) as notify_guess,
             coalesce((select us.guess_mode from core.user_settings us where us.user_id = ${uid}), 'each') as guess_mode,
             coalesce((select us.notify_letters from core.user_settings us where us.user_id = ${uid}), true) as notify_letters,
             coalesce((select us.notify_reminders from core.user_settings us where us.user_id = ${uid}), true) as notify_reminders`);
    return { friendAnswers: r!.notify_guess, friendMode: r!.guess_mode, letters: r!.notify_letters, reminders: r!.notify_reminders };
  };
  app.get('/v1/me/notification-prefs', async (c) => c.json(await readPrefs(c.get('userId'))));
  app.put('/v1/me/notification-prefs', async (c) => {
    const b: { friendAnswers?: boolean; friendMode?: 'each' | 'digest' | 'off'; letters?: boolean; reminders?: boolean } = await parseBody(c, NotificationPrefs);
    const uid = c.get('userId');
    await dbCall(() => sql`insert into core.user_settings(user_id) values (${uid}) on conflict (user_id) do nothing`);
    await dbCall(() => sql`update core.user_settings set guess_mode = coalesce(${b.friendMode ?? null}::text, guess_mode), notify_guess = coalesce(${b.friendAnswers ?? null}::boolean, notify_guess), notify_letters = coalesce(${b.letters ?? null}::boolean, notify_letters), notify_reminders = coalesce(${b.reminders ?? null}::boolean, notify_reminders), updated_at = now() where user_id = ${uid}`);
    return c.json(await readPrefs(uid));
  });
}
