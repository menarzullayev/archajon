import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';

const LetterBody = z.strictObject({ body: z.string().trim().min(1).max(500) });

export function registerLetters(app: Hono<AppEnv>, { sql }: Deps): void {
  app.post('/v1/trees/:id/letters', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, LetterBody);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id === uid) throw new ApiError(403, 'OWN_TREE');
    // hint = first letter of the name the author is known by on this tree (guess name, else Telegram first name)
    const [n] = await sql<{ name: string }[]>`
      select coalesce((select display_name from core.guesses where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null), first_name) as name
      from core.users where id = ${uid}`;
    const hint = Array.from((n?.name ?? '').trim().toUpperCase())[0] ?? null;
    const [row] = await sql<{ id: number; created_at: Date }[]>`
      insert into core.letters (tree_id, author_id, body, hint_letter) values (${id}, ${uid}, ${b.body}, ${hint})
      returning id, created_at`;
    // the response deliberately omits the body
    return c.json({ id: row!.id, createdAt: row!.created_at }, 201);
  });

  // Owner only by construction: the tree is looked up by owner_id = caller.
  app.get('/v1/trees/me/letters', async (c) => {
    const uid = c.get('userId');
    const [t] = await sql<{ id: string }[]>`select id from core.trees where owner_id = ${uid} and kind = 'personal' and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // The body is nulled in SQL before opens_at (DB clock), so no code path can leak it early.
    const rows = await sql<{ id: number; hint_letter: string | null; created_at: Date; opens_at: Date; opened: boolean; body: string | null; author_name: string | null }[]>`
      select l.id, l.hint_letter, l.created_at, l.opens_at, (l.opens_at <= now()) as opened,
             case when l.opens_at <= now() then l.body end as body,
             case when l.opens_at <= now() then coalesce(g.display_name, u.first_name) end as author_name
      from core.letters l
      left join core.guesses g on g.tree_id = l.tree_id and g.guesser_id = l.author_id and g.deleted_at is null
      join core.users u on u.id = l.author_id
      where l.tree_id = ${t.id} and l.deleted_at is null
      order by l.created_at, l.id limit 500`;
    return c.json({
      letters: rows.map((r) =>
        r.opened
          ? { id: r.id, opened: true, body: r.body, authorName: r.author_name, hintLetter: r.hint_letter, createdAt: r.created_at }
          : { id: r.id, opened: false, hintLetter: r.hint_letter, createdAt: r.created_at },
      ),
    });
  });
}
