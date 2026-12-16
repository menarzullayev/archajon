import type { Sql } from 'postgres';
import type { DraftPort } from './ports.js';

const WINDOW_MINUTES = 30;
const PREFIX = 'letter:';

/**
 * ARCHA.63 M1: the letter a person is writing in the chat. bot.user_state.step = `letter:<tree id | self>`, the person's text and the
 * recipient's name sit in `data`. It expires 30 minutes after the last touch. `step` is shared with payment support: starting one replaces the other.
 */
export function pgDrafts(sql: Sql): DraftPort {
  return {
    async begin(userId, target, name) {
      await sql`insert into bot.user_state(user_id, step, data, updated_at) values (${userId}, ${PREFIX + target}, ${sql.json({ letterName: name.slice(0, 40) })}, now())
                on conflict (user_id) do update set step = ${PREFIX + target}, data = (bot.user_state.data - 'letterText') || ${sql.json({ letterName: name.slice(0, 40) })}, updated_at = now()`;
    },
    async get(userId) {
      const [r] = await sql<{ step: string; name: string | null; text: string | null }[]>`
        select step, data ->> 'letterName' as name, data ->> 'letterText' as text from bot.user_state
         where user_id = ${userId} and step like ${PREFIX + '%'} and updated_at > now() - make_interval(mins => ${WINDOW_MINUTES})`;
      return r ? { target: r.step.slice(PREFIX.length), name: r.name ?? '', text: r.text } : null;
    },
    async setText(userId, text) {
      await sql`update bot.user_state set data = jsonb_set(data, '{letterText}', to_jsonb(${text}::text)), updated_at = now() where user_id = ${userId} and step like ${PREFIX + '%'}`;
    },
    async clear(userId) {
      const r = await sql`update bot.user_state set step = null, data = data - 'letterText' - 'letterName', updated_at = now() where user_id = ${userId} and step like ${PREFIX + '%'} returning 1`;
      return r.length > 0;
    },
  };
}

/** Process memory only: for tests and a bot started without a database. */
export function memoryDrafts(now: () => number = Date.now): DraftPort {
  const m = new Map<number, { target: string; name: string; text: string | null; at: number }>();
  const live = (id: number) => { const d = m.get(id); return d && now() - d.at < WINDOW_MINUTES * 60_000 ? d : null; };
  return {
    async begin(id, target, name) { m.set(id, { target, name, text: null, at: now() }); },
    async get(id) { const d = live(id); return d ? { target: d.target, name: d.name, text: d.text } : null; },
    async setText(id, text) { const d = live(id); if (d) m.set(id, { ...d, text, at: now() }); },
    async clear(id) { const had = !!live(id); m.delete(id); return had; },
  };
}
