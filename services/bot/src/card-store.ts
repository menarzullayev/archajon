import type { Sql } from 'postgres';
import type { CardDraft, CardStore } from './card-ports.js';

/** bot.user_state.data keys used here: card (the draft), cardMarkOff (Pro's mark switch), cardAi ({day, n}: free AI wishes taken that day). Other keys of data are never touched. */
export function pgCardStore(sql: Sql): CardStore {
  const ensure = (tx: Sql, userId: number) => tx`insert into bot.user_state(user_id) values (${userId}) on conflict (user_id) do nothing`;
  return {
    async get(userId) {
      const [r] = await sql<{ card: CardDraft | null }[]>`select data -> 'card' as card from bot.user_state where user_id = ${userId}`;
      return r?.card ?? null;
    },
    async set(userId, draft) {
      if (!draft) { await sql`update bot.user_state set data = data - 'card' where user_id = ${userId}`; return; }
      await sql`insert into bot.user_state(user_id, data) values (${userId}, jsonb_build_object('card', ${sql.json(draft as never)}))
                on conflict (user_id) do update set data = jsonb_set(bot.user_state.data, '{card}', ${sql.json(draft as never)})`;
    },
    async markOff(userId) {
      const [r] = await sql<{ off: boolean | null }[]>`select (data ->> 'cardMarkOff')::boolean as off from bot.user_state where user_id = ${userId}`;
      return r?.off === true;
    },
    async setMarkOff(userId, off) {
      await sql`insert into bot.user_state(user_id, data) values (${userId}, jsonb_build_object('cardMarkOff', ${off}::boolean))
                on conflict (user_id) do update set data = jsonb_set(bot.user_state.data, '{cardMarkOff}', to_jsonb(${off}::boolean))`;
    },
    async takeAiFree(userId, day, max) {
      return sql.begin(async (tx) => {
        await ensure(tx as unknown as Sql, userId);
        const [r] = await tx<{ day: string | null; n: number | null }[]>`select data #>> '{cardAi,day}' as day, (data #>> '{cardAi,n}')::int as n from bot.user_state where user_id = ${userId} for update`;
        const used = r?.day === day ? (r.n ?? 0) : 0;
        if (used >= max) return false;
        await tx`update bot.user_state set data = jsonb_set(data, '{cardAi}', jsonb_build_object('day', ${day}::text, 'n', ${used + 1}::int)) where user_id = ${userId}`;
        return true;
      });
    },
    async giveBackAiFree(userId, day) {
      await sql`update bot.user_state set data = jsonb_set(data, '{cardAi,n}', to_jsonb(greatest(0, (data #>> '{cardAi,n}')::int - 1)))
                where user_id = ${userId} and data #>> '{cardAi,day}' = ${day} and (data #>> '{cardAi,n}')::int > 0`;
    },
    async aiFreeLeft(userId, day, max) {
      const [r] = await sql<{ day: string | null; n: number | null }[]>`select data #>> '{cardAi,day}' as day, (data #>> '{cardAi,n}')::int as n from bot.user_state where user_id = ${userId}`;
      return Math.max(0, max - (r?.day === day ? (r.n ?? 0) : 0));
    },
  };
}

/** Process memory only: tests and a bot started without a database. */
export function memoryCardStore(): CardStore {
  const drafts = new Map<number, CardDraft>();
  const off = new Set<number>();
  const ai = new Map<number, { day: string; n: number }>();
  const used = (u: number, day: string) => (ai.get(u)?.day === day ? ai.get(u)!.n : 0);
  return {
    async get(u) { const d = drafts.get(u); return d ? { ...d } : null; },
    async set(u, d) { if (d) drafts.set(u, { ...d }); else drafts.delete(u); },
    async markOff(u) { return off.has(u); },
    async setMarkOff(u, v) { if (v) off.add(u); else off.delete(u); },
    async takeAiFree(u, day, max) { const n = used(u, day); if (n >= max) return false; ai.set(u, { day, n: n + 1 }); return true; },
    async giveBackAiFree(u, day) { const n = used(u, day); if (n > 0) ai.set(u, { day, n: n - 1 }); },
    async aiFreeLeft(u, day, max) { return Math.max(0, max - used(u, day)); },
  };
}
