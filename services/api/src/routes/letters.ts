import type { Hono } from 'hono';
import { z } from 'zod';
import { anonLabel } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';

export const LetterBody = z.strictObject({ body: z.string().trim().min(1).max(500) });

export function registerLetters(app: Hono<AppEnv>, { sql, ledger }: Deps): void {
  app.post('/v1/trees/:id/letters', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, LetterBody);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id === uid) throw new ApiError(403, 'OWN_TREE');
    // hint = first letter of the name the author is known by on this tree (guess name, else Telegram first name)
    // a guess with a hidden name gives no hint either (ARCHA.35)
    const [n] = await sql<{ name: string; hidden: boolean }[]>`
      select coalesce((select display_name from core.guesses where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null), first_name) as name,
             coalesce((select name_hidden from core.guesses where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null), false) as hidden
      from core.users where id = ${uid}`;
    const hint = n?.hidden ? null : Array.from((n?.name ?? '').trim().toUpperCase())[0] ?? null;
    const [row] = await sql<{ id: number; created_at: Date }[]>`
      insert into core.letters (tree_id, author_id, body, hint_letter) values (${id}, ${uid}, ${b.body}, ${hint})
      returning id, created_at`;
    // the response deliberately omits the body
    return c.json({ id: row!.id, createdAt: row!.created_at }, 201);
  });

  // Opens one letter before its date for points (ARCHA.19). The ledger charges at its own price; the key makes a retry free.
  app.post('/v1/letters/:id/unlock', async (c) => {
    const uid = c.get('userId');
    const id = Number(c.req.param('id'));
    if (!Number.isSafeInteger(id) || id <= 0) throw new ApiError(400, 'INVALID_ID');
    const [l] = await sql<{ owner_id: number; open: boolean }[]>`
      select t.owner_id, core.letter_is_open(l.id) as open
      from core.letters l join core.trees t on t.id = l.tree_id where l.id = ${id} and l.deleted_at is null and t.deleted_at is null`;
    if (!l) throw new ApiError(404, 'NOT_FOUND');
    if (l.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
    if (l.open) return c.json({ opened: true, charged: 0 });
    let spent;
    try {
      spent = await ledger.spend({ userId: uid, itemId: 'letter_unlock', idempotencyKey: `unlock:${uid}:${id}`, ref: `letter:${id}` });
    } catch (e) {
      if (e instanceof LedgerError && e.code === 'INSUFFICIENT_POINTS') throw new ApiError(409, 'INSUFFICIENT_POINTS');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
    // the charge is idempotent on the key: if this insert fails, the next try sees a duplicate spend and finishes the unlock without charging again
    await sql`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (${id}, ${uid}, ${`unlock:${uid}:${id}`}) on conflict do nothing`;
    return c.json({ opened: true, charged: spent.charged, balance: spent.balance });
  });

  // Owner only by construction: the tree is looked up by owner_id = caller.
  app.get('/v1/trees/me/letters', async (c) => {
    const uid = c.get('userId');
    const [t] = await sql<{ id: string }[]>`select id from core.trees where owner_id = ${uid} and kind = 'personal' and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // The body is nulled in SQL before opens_at (DB clock), so no code path can leak it early.
    const rows = await sql<{ id: number; hint_letter: string | null; created_at: Date; opens_at: Date; opened: boolean; body: string | null; author_name: string | null; name_hidden: boolean | null }[]>`
      select l.id, l.hint_letter, l.created_at, l.opens_at, core.letter_is_open(l.id) as opened,
             case when core.letter_is_open(l.id) then l.body end as body,
             case when core.letter_is_open(l.id) then coalesce(g.display_name, u.first_name) end as author_name, g.name_hidden
      from core.letters l
      left join core.guesses g on g.tree_id = l.tree_id and g.guesser_id = l.author_id and g.deleted_at is null
      join core.users u on u.id = l.author_id
      where l.tree_id = ${t.id} and l.deleted_at is null
      order by l.created_at, l.id limit 500`;
    const anon = rows.some((r) => r.opened && r.name_hidden) ? await anonLabel(sql, uid) : '';
    return c.json({
      letters: rows.map((r) =>
        r.opened
          ? { id: r.id, opened: true, body: r.body, authorName: r.name_hidden ? anon : r.author_name, hintLetter: r.hint_letter, createdAt: r.created_at }
          : { id: r.id, opened: false, hintLetter: r.hint_letter, createdAt: r.created_at },
      ),
    });
  });
}
