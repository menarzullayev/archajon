import { GrammyError, type Api } from 'grammy';
import type { InlineKeyboardMarkup } from 'grammy/types';
import { z } from 'zod';
import { customEmojiEntities, splitLeadingEmoji } from './emoji.js';
import { signedHeaders } from './hmac.js';
import {
  BlockedError, type ApiPort, type Button, type InlineResult, type LedgerPort, type PaidInput, type PreCheckoutInput,
  type PreCheckoutResult, type TelegramPort, type TreeSummary,
} from './ports.js';

type Fetch = typeof fetch;

async function signedPost(fetchImpl: Fetch, key: string, url: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const raw = JSON.stringify(body);
  const res = await fetchImpl(url, { method: 'POST', headers: signedHeaders(key, raw), body: raw, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`internal call failed (HTTP ${res.status})`);
  return res.json();
}

export function httpLedger(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): LedgerPort {
  return {
    async preCheckout(i: PreCheckoutInput): Promise<PreCheckoutResult> {
      // Telegram allows 10 s in total; leave headroom for the answer call.
      const j = z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), error: z.string() })])
        .parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/v1/stars/pre-checkout`, i, 7000));
      return j;
    },
    async paid(i: PaidInput) {
      const j = z.object({ duplicate: z.boolean() }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/v1/stars/paid`, i, 15000));
      return { duplicate: j.duplicate };
    },
  };
}

async function signedGet(fetchImpl: Fetch, key: string, url: string): Promise<unknown | null> {
  const res = await fetchImpl(url, { headers: signedHeaders(key, ''), signal: AbortSignal.timeout(3000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`internal call failed (HTTP ${res.status})`);
  return res.json();
}

const Tree = z.object({ treeId: z.string().uuid(), title: z.string().nullable(), guessCount: z.number().int().min(0), ownerId: z.number().int(), ownerName: z.string().nullable().optional() });
const Status = z.object({ exists: z.boolean(), banned: z.boolean(), language: z.string().nullable(), notificationsOn: z.boolean(), timezone: z.string().nullable().optional() });
const Updated = z.object({ updated: z.boolean() });

export function httpApi(baseUrl: string, hmacKey: string, fetchImpl: Fetch = fetch): ApiPort {
  return {
    async getTreeByOwner(userId): Promise<TreeSummary | null> {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/tree`);
      return j === null ? null : Tree.parse(j);
    },
    async getTree(treeId) {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/trees/${encodeURIComponent(treeId)}`);
      return j === null ? null : Tree.parse(j);
    },
    async confirmMember(chatId, userId, title, present) {
      z.object({ ok: z.literal(true) }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/groups/${chatId}/members`, { userId, ...(title ? { title: title.slice(0, 100) } : {}), present }, 3000));
    },
    async userStatus(userId) {
      const j = await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/status`);
      return Status.parse(j);
    },
    async setLanguage(userId, lang) {
      return Updated.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/language`, { lang }, 3000)).updated;
    },
    async setNotifications(userId, on) {
      return Updated.parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/notifications`, { on }, 3000)).updated;
    },
    async recordSource(userId, src) {
      return z.object({ recorded: z.boolean() }).parse(await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/users/${userId}/source`, { src }, 2000)).recorded;
    },
    async playersCount() {
      return z.object({ players: z.number().int().nonnegative() }).parse(await signedGet(fetchImpl, hmacKey, `${baseUrl}/internal/stats/players`)).players;
    },
    async track(userId, name, props) {
      // analytics must never hold up or break a reply
      await signedPost(fetchImpl, hmacKey, `${baseUrl}/internal/funnel`, { userId, name, props }, 2000).catch(() => {});
    },
  };
}

/** `rich` = coloured buttons and (when `emoji`) custom-emoji icons; the plain form is the retry when Telegram rejects them. */
function markup(rows: Button[][], rich: boolean, emoji: boolean) {
  return {
    inline_keyboard: rows.map((row) => row.map((b) => {
      const icon = rich && emoji ? splitLeadingEmoji(b.text) : null;
      return {
        text: icon ? icon.rest : b.text,
        ...('url' in b ? { url: b.url } : 'webApp' in b ? { web_app: { url: b.webApp } } : 'callbackData' in b ? { callback_data: b.callbackData } : { switch_inline_query: b.switchInline }),
        ...(rich && b.style ? { style: b.style } : {}),
        ...(icon ? { icon_custom_emoji_id: icon.id } : {}),
      };
    })),
  };
}
const hasRich = (rows: Button[][] | undefined, emoji: boolean) => !!rows?.some((r) => r.some((b) => b.style || (emoji && splitLeadingEmoji(b.text))));
const entitiesOf = (text: string, emoji: boolean) => (emoji ? customEmojiEntities(text) : []);

/** 403 means the user blocked the bot or deactivated. */
function mapError(e: unknown): never {
  if (e instanceof GrammyError && e.error_code === 403) throw new BlockedError();
  throw e;
}

type ApiSubset = Pick<Api, 'sendMessage' | 'sendAnimation' | 'answerCallbackQuery' | 'answerPreCheckoutQuery' | 'answerInlineQuery' | 'editMessageReplyMarkup' | 'editMessageText' | 'editMessageCaption' | 'deleteMessage' | 'setChatMenuButton'>;

/** `customEmoji` (env CUSTOM_EMOJI=1): send pack emoji as custom_emoji entities / button icons. Needs the bot owner to have Telegram Premium; otherwise Telegram shows the Unicode fallback that stays in the text. */
export function grammyTelegram(api: ApiSubset, opts: { customEmoji?: boolean } = {}): TelegramPort {
  const emoji = opts.customEmoji === true;
  // `style` is newer than grammY's types; cast, and retry without style/custom emoji if Telegram rejects the request.
  return {
    async sendMessage(chatId, text, buttons, opts) {
      const send = (rich: boolean) => {
        const entities = rich ? entitiesOf(text, emoji) : [];
        return api.sendMessage(chatId, text, {
          ...(opts?.silent ? { disable_notification: true } : {}),
          ...(entities.length ? { entities } : {}),
          ...(buttons ? { reply_markup: markup(buttons, rich, emoji) as InlineKeyboardMarkup } : {}),
        });
      };
      try {
        await send(true);
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && (hasRich(buttons, emoji) || entitiesOf(text, emoji).length > 0)) {
          try {
            await send(false);
            return;
          } catch (e2) {
            mapError(e2);
          }
        }
        mapError(e);
      }
    },
    async sendAnimation(chatId, animation, caption, buttons) {
      const send = (rich: boolean) => {
        const entities = rich ? entitiesOf(caption, emoji) : [];
        return api.sendAnimation(chatId, animation, {
          caption,
          ...(entities.length ? { caption_entities: entities } : {}),
          ...(buttons ? { reply_markup: markup(buttons, rich, emoji) as InlineKeyboardMarkup } : {}),
        });
      };
      try {
        await send(true);
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && (hasRich(buttons, emoji) || entitiesOf(caption, emoji).length > 0)) {
          try {
            await send(false);
            return;
          } catch (e2) {
            mapError(e2);
          }
        }
        mapError(e);
      }
    },
    async answerCallbackQuery(id, text) {
      try {
        await api.answerCallbackQuery(id, text ? { text } : {});
      } catch (e) {
        // A stale/expired callback id is harmless.
        if (!(e instanceof GrammyError && e.error_code === 400)) throw e;
      }
    },
    async editButtons(chatId, messageId, buttons) {
      const edit = (rich: boolean) => api.editMessageReplyMarkup(chatId, messageId, { reply_markup: (buttons.length ? markup(buttons, rich, emoji) : { inline_keyboard: [] }) as InlineKeyboardMarkup });
      try {
        await edit(true);
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description)) return;   // the same buttons again: nothing to do
        if (e instanceof GrammyError && e.error_code === 400 && hasRich(buttons, emoji)) {
          try { await edit(false); return; } catch (e2) { mapError(e2); }
        }
        mapError(e);
      }
    },
    async editMessage(chatId, messageId, text, buttons, media) {
      const edit = (rich: boolean) => {
        const entities = rich ? entitiesOf(text, emoji) : [];
        const reply_markup = markup(buttons, rich, emoji) as InlineKeyboardMarkup;
        return media
          ? api.editMessageCaption(chatId, messageId, { caption: text, ...(entities.length ? { caption_entities: entities } : {}), reply_markup })
          : api.editMessageText(chatId, messageId, text, { ...(entities.length ? { entities } : {}), reply_markup });
      };
      const notModified = (e: unknown) => e instanceof GrammyError && e.error_code === 400 && /not modified/i.test(e.description);
      try {
        await edit(true);
        return true;
      } catch (e) {
        if (notModified(e)) return true;   // the same content again (a repeated press): nothing to do
        if (!(e instanceof GrammyError && e.error_code === 400)) mapError(e);
        if (hasRich(buttons, emoji) || entitiesOf(text, emoji).length > 0) {
          try { await edit(false); return true; } catch (e2) { if (notModified(e2)) return true; if (!(e2 instanceof GrammyError && e2.error_code === 400)) mapError(e2); }
        }
        return false;   // 400: message too old, not found or not editable
      }
    },
    async deleteMessage(chatId, messageId) {
      try {
        await api.deleteMessage(chatId, messageId);
      } catch (e) {
        if (!(e instanceof GrammyError && e.error_code === 400)) mapError(e);   // already deleted / too old: harmless
      }
    },
    async setMenuButton(chatId, text, url) {
      try {
        await api.setChatMenuButton({ chat_id: chatId, menu_button: { type: 'web_app', text, web_app: { url } } });
      } catch (e) {
        mapError(e);
      }
    },
    async answerPreCheckoutQuery(id, ok, errorMessage) {
      await (ok ? api.answerPreCheckoutQuery(id, true) : api.answerPreCheckoutQuery(id, false, { error_message: errorMessage ?? 'Error' }));
    },
    async answerInlineQuery(id, results: InlineResult[], cacheTime) {
      const build = (rich: boolean) => results.map((r) => ({
        type: 'article' as const,
        id: r.id,
        title: r.title,
        ...(r.description ? { description: r.description } : {}),
        input_message_content: { message_text: r.text, ...(rich && entitiesOf(r.text, emoji).length ? { entities: entitiesOf(r.text, emoji) } : {}) },
        ...(r.buttons ? { reply_markup: markup(r.buttons, rich, emoji) } : {}),
      }));
      try {
        await api.answerInlineQuery(id, build(true) as never, { cache_time: cacheTime, is_personal: true });
      } catch (e) {
        if (e instanceof GrammyError && e.error_code === 400 && results.some((r) => hasRich(r.buttons, emoji) || entitiesOf(r.text, emoji).length > 0)) {
          await api.answerInlineQuery(id, build(false) as never, { cache_time: cacheTime, is_personal: true });
          return;
        }
        throw e;
      }
    },
  };
}

/** Bot API methods newer than grammY. The URL carries the token: never log it or include it in errors. Not used in tests. */
export async function rawCall(token: string, method: string, params: Record<string, unknown>, fetchImpl: Fetch = fetch): Promise<unknown> {
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {
    throw new Error(`telegram ${method} request failed`);
  });
  const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!res.ok || j.ok !== true) throw new Error(`telegram ${method} refused (HTTP ${res.status})`);
  return j.result;
}
