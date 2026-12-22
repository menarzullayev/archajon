import type { Hono } from 'hono';
import { z } from 'zod';
import { pickLang, t, type Lang } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';

/**
 * Idea 12: Telegram's own share of a message the bot prepared (Bot API savePreparedInlineMessage, Mini App shareMessage).
 * Only the tree's owner can prepare it; the link must be the tree's own Mini App link (checked against the tree id), so the
 * route cannot be used to send any other link. The Telegram call sits behind this port so tests never reach the network.
 */
export const PreparedShareBody = z.strictObject({ link: z.string().max(200).regex(/^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}\?startapp=tree_[0-9a-f-]{36}$/), kind: z.enum(['article', 'video']).optional() });

export function treeLinkPattern(treeId: string): RegExp {
  return new RegExp(`^https://t\\.me/[A-Za-z0-9_]{5,32}\\?startapp=tree_${treeId}$`);
}

/** The article the person's chat gets: the text with the tree link, and an Open button. */
export function preparedArticle(treeId: string, lang: Lang, name: string | null, link: string) {
  const text = name ? t(lang, 'botPreparedText').replace('{name}', name) : t(lang, 'botPreparedTextAnon');
  return {
    type: 'article' as const,
    id: `tree-${treeId}`,
    title: t(lang, 'botPreparedTitle'),
    description: t(lang, 'botPreparedDesc'),
    input_message_content: { message_text: `${text}\n${link}` },
    reply_markup: { inline_keyboard: [[{ text: t(lang, 'botPreparedBtn'), url: link }]] },
  };
}

/** idea 23: the person's latest card video (file_id kept by the bot in bot.user_state), as a cached video result with the same text and button */
export function preparedVideo(treeId: string, lang: Lang, name: string | null, link: string, fileId: string) {
  const text = name ? t(lang, 'botPreparedText').replace('{name}', name) : t(lang, 'botPreparedTextAnon');
  return {
    type: 'video' as const,
    id: `video-${treeId}`,
    video_file_id: fileId,
    title: t(lang, 'botPreparedTitle'),
    caption: `${text}\n${link}`,
    reply_markup: { inline_keyboard: [[{ text: t(lang, 'botPreparedBtn'), url: link }]] },
  };
}

export interface PreparedShareReply { id: string; expiration_date: number }

/** Bot API savePreparedInlineMessage for one person. null = Telegram refused (the person blocks sharing, or the call failed). */
export async function savePreparedMessage(botToken: string, userId: number, result: unknown, f: typeof fetch = fetch): Promise<PreparedShareReply | null> {
  const res = await f(`https://api.telegram.org/bot${botToken}/savePreparedInlineMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user_id: userId, result, allow_user_chats: true, allow_group_chats: true, allow_bot_chats: false, allow_channel_chats: false }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const j = (await res.json().catch(() => null)) as { ok?: boolean; result?: PreparedShareReply } | null;
  return j?.ok && j.result?.id ? j.result : null;
}

export function registerPreparedShare(app: Hono<AppEnv>, { sql, config, botVideo }: Deps): void {
  app.post('/v1/trees/:id/prepared-share', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, PreparedShareBody);
    if (!treeLinkPattern(id).test(b.link)) throw new ApiError(400, 'LINK_MISMATCH');
    const [t0] = await sql<{ owner_id: number; first_name: string | null; show: boolean | null; lang: string | null }[]>`
      select t.owner_id, u.first_name, us.show_name_publicly as show, u.language_code as lang
      from core.trees t join core.users u on u.id = t.owner_id left join core.user_settings us on us.user_id = t.owner_id
      where t.id = ${id} and t.deleted_at is null`;
    if (!t0) throw new ApiError(404, 'NOT_FOUND');
    if (t0.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
    const lang = pickLang(t0.lang);
    const name = t0.show === false ? null : t0.first_name;
    let result: unknown;
    if (b.kind === 'video') {
      const fileId = botVideo ? await botVideo.get(uid).catch(() => null) : null;
      if (!fileId) throw new ApiError(404, 'NO_VIDEO');
      result = preparedVideo(id, lang, name, b.link, fileId);
    } else {
      result = preparedArticle(id, lang, name, b.link);
    }
    const reply = await savePreparedMessage(config.BOT_TOKEN, uid, result);
    if (!reply) throw new ApiError(503, 'SHARE_UNAVAILABLE');
    return c.json({ id: reply.id, expirationDate: reply.expiration_date });
  });
}
