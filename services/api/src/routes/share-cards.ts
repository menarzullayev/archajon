import type { Hono } from 'hono';
import { CARD_MARK, LANGS, SHARE_CARD_KINDS, renderShareCard, type Lang, type ShareCardKind } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { treeIdParam, type AppEnv, type Deps } from '../http.ts';

const isKind = (s: string): s is ShareCardKind => (SHARE_CARD_KINDS as readonly string[]).includes(s);
const isLang = (s: string | undefined): s is Lang => s !== undefined && (LANGS as readonly string[]).includes(s);

/** B4 item 2: the SVG card of a tree, built from its public numbers; every fetch counts a view, every share counts in tree_stats. */
export function registerShareCards(app: Hono<AppEnv>, { sql }: Deps): void {
  const loadTree = async (id: string, uid: number) => {
    const [t] = await sql<{ id: string; title: string; level: string; visibility: string; owner_id: number; guess_count: number }[]>`
      select id, title, level, visibility, owner_id, guess_count from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.visibility === 'closed' && t.owner_id !== uid) throw new ApiError(403, 'TREE_CLOSED');
    return t;
  };

  app.get('/v1/trees/:id/share-card/:kind', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const kind = c.req.param('kind');
    const lang = c.req.query('lang') ?? 'uz';
    if (!isKind(kind)) throw new ApiError(400, 'INVALID_ID');
    if (!isLang(lang)) throw new ApiError(400, 'INVALID_QUERY');
    const t = await loadTree(id, uid);
    // the card changes when the tree grows: one cache row per version (tree_version = answers, at least 1)
    const version = Math.max(1, t.guess_count);
    await sql`select core.share_card_view(${id}, ${kind}, ${lang}, ${version})`;
    const svg = renderShareCard({ kind, lang, title: t.title, level: t.level, guessCount: t.guess_count, url: `https://t.me/${CARD_MARK.slice(1)}?startapp=tree_${id}` });
    return c.body(svg, 200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-store' });
  });

  app.post('/v1/trees/:id/share-card/:kind/shared', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const kind = c.req.param('kind');
    if (!isKind(kind)) throw new ApiError(400, 'INVALID_ID');
    await loadTree(id, uid);
    await sql`select core.tree_record_share(${id})`;
    return c.json({ ok: true, kind }, 201);
  });
}
