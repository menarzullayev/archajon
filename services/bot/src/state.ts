import type { Sql } from 'postgres';
import { LANGS, type Lang } from './i18n.js';
import type { StatePort } from './ports.js';

/** bot.user_state is the bot's own table: language, the /stop switch (data.notifyOff), and bot.hit_rate_limit for the command limit. `step` belongs to payment support and is never touched here. */
export function pgState(sql: Sql): StatePort {
  return {
    async get(userId) {
      const [r] = await sql<{ lang: string | null; off: boolean | null }[]>`select lang, (data ->> 'notifyOff')::boolean as off from bot.user_state where user_id = ${userId}`;
      const lang = (LANGS as readonly string[]).includes(r?.lang ?? '') ? (r!.lang as Lang) : null;
      return { lang, notifyOff: r?.off === true };
    },
    async setPicture(userId, fileId) {
      await sql`insert into bot.user_state(user_id, data) values (${userId}, jsonb_build_object('picture', ${fileId}::text)) on conflict (user_id) do update set data = jsonb_set(coalesce(bot.user_state.data, '{}'::jsonb), '{picture}', to_jsonb(${fileId}::text))`;
    },
    async elonGet(userId, chatId) {
      const [r] = await sql<{ is_on: boolean | null; tree: string | null; gen: number | null }[]>`select (data -> 'elon' -> ${String(chatId)} ->> 'on')::boolean as is_on, data -> 'elon' -> ${String(chatId)} ->> 'tree' as tree, (data -> 'elon' -> ${String(chatId)} ->> 'gen')::int as gen from bot.user_state where user_id = ${userId}`;
      return { on: r?.is_on === true, tree: r?.tree ?? null, gen: r?.gen ?? 0 };
    },
    async elonSet(userId, chatId, patch) {
      await sql`insert into bot.user_state(user_id, data) values (${userId}, jsonb_build_object('elon', jsonb_build_object(${String(chatId)}::text, ${sql.json(patch as never)}))) on conflict (user_id) do update set data = jsonb_set(coalesce(bot.user_state.data, '{}'::jsonb), '{elon}', coalesce(bot.user_state.data -> 'elon', '{}'::jsonb) || jsonb_build_object(${String(chatId)}::text, coalesce(bot.user_state.data -> 'elon' -> ${String(chatId)}, '{}'::jsonb) || ${sql.json(patch as never)}), true)`;
    },
    async setVideo(userId, fileId) {
      await sql`insert into bot.user_state(user_id, data) values (${userId}, jsonb_build_object('video', ${fileId}::text)) on conflict (user_id) do update set data = jsonb_set(coalesce(bot.user_state.data, '{}'::jsonb), '{video}', to_jsonb(${fileId}::text))`;
    },
    async videoOf(userId) {
      const [r] = await sql<{ v: string | null }[]>`select data ->> 'video' as v from bot.user_state where user_id = ${userId}`;
      return r?.v ?? null;
    },
    async pictureOf(userId) {
      const [r] = await sql<{ pic: string | null }[]>`select data ->> 'picture' as pic from bot.user_state where user_id = ${userId}`;
      return r?.pic ?? null;
    },
    async setLang(userId, lang) {
      await sql`insert into bot.user_state(user_id, lang) values (${userId}, ${lang}) on conflict (user_id) do update set lang = excluded.lang`;
    },
    async setNotifyOff(userId, off) {
      const [r] = await sql<{ was: boolean | null }[]>`
        with prev as (select (data ->> 'notifyOff')::boolean as was from bot.user_state where user_id = ${userId}),
        up as (insert into bot.user_state(user_id, data) values (${userId}, jsonb_build_object('notifyOff', ${off}::boolean))
               on conflict (user_id) do update set data = jsonb_set(bot.user_state.data, '{notifyOff}', to_jsonb(${off}::boolean)) returning 1)
        select (select was from prev) as was from up`;
      return (r?.was === true) !== off;
    },
    async hit(key, windowSeconds, max) {
      const [r] = await sql<{ ok: boolean }[]>`select bot.hit_rate_limit(${key}, ${windowSeconds}, ${max}) as ok`;
      return r!.ok;
    },
  };
}

/** Process memory only: for tests and a bot started without a database. Everything is lost on restart. */
export function memoryState(now: () => number = Date.now): StatePort {
  const users = new Map<number, { lang: Lang | null; notifyOff: boolean }>();
  const hits = new Map<string, { start: number; n: number }>();
  const pictures = new Map<number, string>();
  const videos = new Map<number, string>();
  const elon = new Map<string, { on: boolean; tree: string | null; gen: number }>();
  return {
    async setPicture(id, fileId) { pictures.set(id, fileId); },
    async elonGet(id, chatId) { return elon.get(id + ':' + chatId) ?? { on: false, tree: null, gen: 0 }; },
    async elonSet(id, chatId, patch) { const k = id + ':' + chatId; elon.set(k, { ...(elon.get(k) ?? { on: false, tree: null, gen: 0 }), ...patch } as { on: boolean; tree: string | null; gen: number }); },
    async pictureOf(id) { return pictures.get(id) ?? null; },
    async setVideo(id, fileId) { videos.set(id, fileId); },
    async videoOf(id) { return videos.get(id) ?? null; },
    async get(id) { return { ...(users.get(id) ?? { lang: null, notifyOff: false }) }; },
    async setLang(id, lang) { users.set(id, { ...(users.get(id) ?? { lang: null, notifyOff: false }), lang }); },
    async setNotifyOff(id, off) { const u = users.get(id) ?? { lang: null, notifyOff: false }; users.set(id, { ...u, notifyOff: off }); return u.notifyOff !== off; },
    async hit(key, windowSeconds, max) {
      const w = Math.floor(now() / 1000 / windowSeconds);
      const h = hits.get(key);
      const n = h && h.start === w ? h.n + 1 : 1;
      hits.set(key, { start: w, n });
      return n <= max;
    },
  };
}
